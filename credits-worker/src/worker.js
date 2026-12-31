/**
 * WhyPen Hosted Credits & AI Proxy Gateway (Cloudflare Workers + D1 + Creem)
 *
 * Strictly isolated from the open-source WhyPen client:
 *   - Upstream AI API keys live ONLY in Cloudflare Worker secrets.
 *   - Payments use Creem one-time credit packs (supports global cards & local payment methods, zero subscription disputes).
 *   - Atomic conditional SQL prevents negative balances under concurrent requests.
 *   - Idempotent webhook verification prevents duplicate credit grants.
 */

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_CHARS_BY_EFFORT = { low: 60_000, medium: 60_000, high: 120_000 };

function sanitizeReturnUrl(raw, fallback = 'https://whypen.lemmapen.com') {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol === 'https:' && (u.hostname === 'lemmapen.com' || u.hostname.endsWith('.lemmapen.com'))) {
      return `${u.origin}${u.pathname}`;
    }
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return `${u.origin}${u.pathname}`;
    }
  } catch {
    // Fall through to default
  }
  return fallback;
}

function computeDynamicReserve(effort, totalChars) {
  const clean = ['low', 'medium', 'high'].includes(effort) ? effort : 'medium';
  const estInTokens = Math.ceil(Math.max(0, totalChars) / 3);
  const estOutTokens = clean === 'high' ? 2048 : 1024;
  return Math.max(
    EFFORT_RESERVE_CREDITS[clean],
    computeCreditsUsed({ effort: clean, promptTokens: estInTokens, completionTokens: estOutTokens })
  );
}

// Credit cost model: 1,000 credits = $1.00 retail (~50 deep questions or ~100 balanced questions)
export const EFFORT_RESERVE_CREDITS = {
  low: 12,
  medium: 20,
  high: 38,
};

export function computeCreditsUsed({ effort = 'medium', promptTokens = 0, completionTokens = 0 } = {}) {
  const cleanEffort = ['low', 'medium', 'high'].includes(effort) ? effort : 'medium';
  const totalIn = Math.max(0, Number(promptTokens || 0));
  const totalOut = Math.max(0, Number(completionTokens || 0));
  if (totalIn === 0 && totalOut === 0) {
    return EFFORT_RESERVE_CREDITS[cleanEffort];
  }
  // Retail credit rates per 1k tokens (comfortable margin over DeepSeek / Gemini Flash / OpenRouter)
  const rates = {
    low: { inPer1k: 1.0, outPer1k: 3.0, min: 4 },
    medium: { inPer1k: 1.5, outPer1k: 4.5, min: 6 },
    high: { inPer1k: 3.0, outPer1k: 9.0, min: 12 },
  }[cleanEffort];

  const raw = (totalIn / 1000) * rates.inPer1k + (totalOut / 1000) * rates.outPer1k;
  return Math.max(rates.min, Math.ceil(raw));
}

export function getCreditPacks(env) {
  let raw = {};
  try {
    raw = JSON.parse(env.CREEM_CREDIT_PACKS || '{}');
  } catch {
    raw = {};
  }
  const defaults = {
    starter: { productId: '', credits: 3000, priceCents: 300, label: 'Starter Pack', badge: '' },
    standard: { productId: '', credits: 10000, priceCents: 900, label: 'Standard Pack', badge: '+11%' },
    pro: { productId: '', credits: 30000, priceCents: 2500, label: 'Pro Pack', badge: '+20%' },
  };
  const out = {};
  for (const id of ['starter', 'standard', 'pro']) {
    const src = raw[id] || defaults[id];
    out[id] = {
      id,
      productId: String(src.productId || ''),
      credits: Number(src.credits || defaults[id].credits),
      priceCents: Number(src.priceCents || defaults[id].priceCents),
      label: String(src.label || defaults[id].label),
      badge: String(src.badge ?? defaults[id].badge),
    };
  }
  return out;
}

function randomHex(bytes = 16) {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyCreemSignature(rawBody, signatureHeader, webhookSecret) {
  if (!rawBody || !signatureHeader || !webhookSecret) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  const expected = [...new Uint8Array(sigBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const actual = String(signatureHeader).trim().toLowerCase().replace(/^sha256=/, '');
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

function buildCorsHeaders(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
  if (
    origin &&
    (allowed.includes(origin) ||
      /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin) ||
      /^https:\/\/([a-z0-9-]+\.)?lemmapen\.com$/i.test(origin))
  ) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function jsonResp(data, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

async function authenticateBearer(env, req) {
  const auth = req.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const tokenHash = await sha256Hex(m[1].trim());
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.balance_credits, u.welcome_granted
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  )
    .bind(tokenHash, now)
    .first();
  return row || null;
}

function creemApiBase(env) {
  if (env.CREEM_API_BASE) return env.CREEM_API_BASE;
  return env.CREEM_TEST_MODE === '1' ? 'https://test-api.creem.io' : 'https://api.creem.io';
}

export async function handleCreemWebhook(env, rawBody, signature) {
  if (!env.CREEM_WEBHOOK_SECRET) {
    return { status: 503, body: { ok: false, error: 'Webhook secret not configured' } };
  }
  const valid = await verifyCreemSignature(rawBody, signature, env.CREEM_WEBHOOK_SECRET);
  if (!valid) {
    return { status: 401, body: { ok: false, error: 'Invalid Creem signature' } };
  }

  let evt;
  try {
    evt = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false, error: 'Invalid JSON payload' } };
  }

  const eventType = String(evt?.eventType || evt?.type || '');
  if (eventType !== 'checkout.completed' && eventType !== 'order.paid') {
    return { status: 200, body: { ok: true, ignored: eventType } };
  }

  const obj = evt?.object || evt?.data || {};
  const meta = obj?.metadata || obj?.order?.metadata || {};
  const orderId = String(meta.orderId || obj?.request_id || '');
  if (!orderId) {
    return { status: 200, body: { ok: true, ignored: 'missing_order_id' } };
  }

  const order = await env.DB.prepare('SELECT * FROM credit_orders WHERE id = ?').bind(orderId).first();
  if (!order) {
    return { status: 200, body: { ok: true, ignored: 'order_not_found' } };
  }
  if (order.status === 'paid') {
    return { status: 200, body: { ok: true, duplicate: true } };
  }
  const orderStatus = String(obj?.order?.status || obj?.status || '').toLowerCase();
  if (orderStatus && !['paid', 'completed', 'succeeded'].includes(orderStatus)) {
    return { status: 200, body: { ok: true, ignored: 'unpaid_order' } };
  }
  if (order.provider_checkout_id && obj?.id && String(obj.id) !== String(order.provider_checkout_id)) {
    return { status: 200, body: { ok: true, ignored: 'checkout_mismatch' } };
  }

  const now = Date.now();
  const providerOrderId = String(obj?.order?.id || obj?.id || '');

  // Atomic idempotent transition: only succeeds once even under concurrent webhook retries
  const updOrder = await env.DB.prepare(
    `UPDATE credit_orders
     SET status = 'paid', provider_order_id = ?, paid_at = ?
     WHERE id = ? AND status = 'pending'`
  )
    .bind(providerOrderId, now, orderId)
    .run();

  if (!updOrder.meta?.changes) {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  await env.DB.prepare(
    'UPDATE users SET balance_credits = balance_credits + ?, updated_at = ? WHERE id = ?'
  )
    .bind(order.credits, now, order.user_id)
    .run();

  const u = await env.DB.prepare('SELECT balance_credits FROM users WHERE id = ?').bind(order.user_id).first();
  const balanceAfter = Number(u?.balance_credits || 0);

  await env.DB.prepare(
    `INSERT INTO credit_ledger (id, user_id, delta, balance_after, kind, meta_json, created_at)
     VALUES (?, ?, ?, ?, 'purchase', ?, ?)`
  )
    .bind(
      `led_${randomHex(8)}`,
      order.user_id,
      order.credits,
      balanceAfter,
      JSON.stringify({ orderId, packId: order.pack_id, priceCents: order.price_cents }),
      now
    )
    .run();

  return { status: 200, body: { ok: true, credited: order.credits, balanceAfter } };
}

function utcDayStr() {
  return new Date().toISOString().slice(0, 10);
}

async function getDailyFreeStatus(env, userId = null) {
  const day = utcDayStr();
  const globalLimit = Math.max(0, Number(env.FREE_DAILY_GLOBAL_CALLS ?? 90));
  const userLimit = Math.max(0, Number(env.FREE_DAILY_PER_USER_CALLS ?? 3));
  const hasCfAi = Boolean(env.AI && typeof env.AI.run === 'function');
  if (!hasCfAi || globalLimit <= 0 || userLimit <= 0) {
    return {
      enabled: false,
      day,
      globalLimit,
      userLimit,
      globalUsed: 0,
      userUsed: 0,
      globalRemaining: 0,
      userRemaining: 0,
    };
  }
  const gRow = await env.DB.prepare('SELECT used_calls FROM daily_free_usage WHERE day = ? AND scope = ?')
    .bind(day, 'global')
    .first();
  const globalUsed = Number(gRow?.used_calls || 0);
  let userUsed = 0;
  if (userId) {
    const uRow = await env.DB.prepare('SELECT used_calls FROM daily_free_usage WHERE day = ? AND scope = ?')
      .bind(day, `user:${userId}`)
      .first();
    userUsed = Number(uRow?.used_calls || 0);
  }
  const globalRemaining = Math.max(0, globalLimit - globalUsed);
  const userRemaining = Math.max(0, Math.min(userLimit - userUsed, globalRemaining));
  return {
    enabled: true,
    day,
    globalLimit,
    userLimit,
    globalUsed,
    userUsed,
    globalRemaining,
    userRemaining,
  };
}

export async function tryConsumeDailyFreeCall(env, userId) {
  const status = await getDailyFreeStatus(env, userId);
  if (!status.enabled || status.globalRemaining <= 0) {
    return { ok: false, reason: 'global_exhausted', status };
  }
  if (status.userRemaining <= 0) {
    return { ok: false, reason: 'user_exhausted', status };
  }

  const day = status.day;
  // Ensure rows exist, then atomically increment only if under limit
  await env.DB.prepare('INSERT OR IGNORE INTO daily_free_usage (day, scope, used_calls) VALUES (?, ?, 0)')
    .bind(day, 'global')
    .run();
  const gUpd = await env.DB.prepare(
    'UPDATE daily_free_usage SET used_calls = used_calls + 1 WHERE day = ? AND scope = ? AND used_calls < ?'
  )
    .bind(day, 'global', status.globalLimit)
    .run();
  if (!gUpd.meta?.changes) {
    return { ok: false, reason: 'global_exhausted', status: await getDailyFreeStatus(env, userId) };
  }

  const userScope = `user:${userId}`;
  await env.DB.prepare('INSERT OR IGNORE INTO daily_free_usage (day, scope, used_calls) VALUES (?, ?, 0)')
    .bind(day, userScope)
    .run();
  const uUpd = await env.DB.prepare(
    'UPDATE daily_free_usage SET used_calls = used_calls + 1 WHERE day = ? AND scope = ? AND used_calls < ?'
  )
    .bind(day, userScope, status.userLimit)
    .run();
  if (!uUpd.meta?.changes) {
    // Roll back global increment
    await env.DB.prepare(
      'UPDATE daily_free_usage SET used_calls = MAX(0, used_calls - 1) WHERE day = ? AND scope = ?'
    )
      .bind(day, 'global')
      .run();
    return { ok: false, reason: 'user_exhausted', status: await getDailyFreeStatus(env, userId) };
  }

  return { ok: true, status: await getDailyFreeStatus(env, userId) };
}

async function refundDailyFreeCall(env, userId) {
  const day = utcDayStr();
  await env.DB.prepare('UPDATE daily_free_usage SET used_calls = MAX(0, used_calls - 1) WHERE day = ? AND scope = ?')
    .bind(day, 'global')
    .run();
  await env.DB.prepare('UPDATE daily_free_usage SET used_calls = MAX(0, used_calls - 1) WHERE day = ? AND scope = ?')
    .bind(day, `user:${userId}`)
    .run();
}

export async function runCloudflareFreeCompletion(env, { systemPrompt, userPrompt, effort = 'medium' }) {
  const model = env.CF_FREE_MODEL || '@cf/meta/llama-3.1-8b-instruct';
  const res = await env.AI.run(model, {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    max_tokens: effort === 'high' ? 1800 : 1200,
    temperature: 0.65,
  });
  const text = String(res?.response || res?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('Cloudflare Workers AI returned empty response');
  return { text, modelUsed: model };
}

export default {
  async fetch(request, env) {
    const cors = buildCorsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    // 1. Public pack catalog & health
    if (pathname === '/api/credits/packs' && request.method === 'GET') {
      const packs = Object.values(getCreditPacks(env));
      const freePool = await getDailyFreeStatus(env);
      return jsonResp(
        {
          ok: true,
          currency: 'USD',
          welcomeCredits: Number(env.WELCOME_CREDITS || 0),
          freePool,
          checkoutEnabled: Boolean(env.CREEM_API_KEY && env.CREEM_WEBHOOK_SECRET),
          testMode: env.CREEM_TEST_MODE === '1',
          effortReserve: EFFORT_RESERVE_CREDITS,
          packs: packs.map(({ id, label, credits, priceCents, badge }) => ({
            id,
            label,
            credits,
            priceCents,
            badge,
          })),
        },
        200,
        cors
      );
    }

    // 2. Passwordless Email OTP Login (Step 1: Request 6-digit code)
    if (pathname === '/api/auth/request-code' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResp({ ok: false, error: 'Please enter a valid email address.' }, 400, cors);
      }

      const codeNum = (crypto.getRandomValues(new Uint32Array(1))[0] % 900000) + 100000;
      const code = String(codeNum);
      const codeHash = await sha256Hex(`${email}:${code}`);
      const now = Date.now();

      await env.DB.prepare(
        'INSERT INTO otp_codes (id, email, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)'
      )
        .bind(`otp_${randomHex(8)}`, email, codeHash, now + OTP_TTL_MS, now)
        .run();

      if (env.RESEND_API_KEY) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: env.EMAIL_FROM || 'WhyPen <noreply@lemmapen.com>',
            to: [email],
            subject: `Your WhyPen Sign-In Code: ${code}`,
            text: `Your WhyPen verification code is ${code}. It expires in 10 minutes.`,
          }),
        });
        if (!res.ok) {
          return jsonResp({ ok: false, error: 'Failed to send verification email.' }, 502, cors);
        }
        return jsonResp({ ok: true, sent: true }, 200, cors);
      }

      // Dev convenience ONLY when DEV_RETURN_CODE === '1' is explicitly enabled
      if (env.DEV_RETURN_CODE === '1') {
        return jsonResp({ ok: true, sent: false, devCode: code }, 200, cors);
      }
      return jsonResp({ ok: false, error: 'Email delivery is not configured on this gateway.' }, 503, cors);
    }

    // 3. Passwordless Email OTP Login (Step 2: Verify code & issue bearer token)
    if (pathname === '/api/auth/verify-code' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      if (!email || !/^\d{6}$/.test(code)) {
        return jsonResp({ ok: false, error: 'Valid email and 6-digit code are required.' }, 400, cors);
      }

      const day = utcDayStr();
      const failScope = `otp_fail:${email}`;
      const failRow = await env.DB.prepare('SELECT used_calls FROM daily_free_usage WHERE day = ? AND scope = ?')
        .bind(day, failScope)
        .first();
      if (Number(failRow?.used_calls || 0) >= 10) {
        return jsonResp({ ok: false, error: 'Too many failed code attempts today. Please try again later.' }, 429, cors);
      }

      const codeHash = await sha256Hex(`${email}:${code}`);
      const now = Date.now();
      const otp = await env.DB.prepare(
        `SELECT id FROM otp_codes
         WHERE email = ? AND code_hash = ? AND used = 0 AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`
      )
        .bind(email, codeHash, now)
        .first();

      if (!otp) {
        await env.DB.prepare('INSERT OR IGNORE INTO daily_free_usage (day, scope, used_calls) VALUES (?, ?, 0)')
          .bind(day, failScope)
          .run();
        await env.DB.prepare('UPDATE daily_free_usage SET used_calls = used_calls + 1 WHERE day = ? AND scope = ?')
          .bind(day, failScope)
          .run();
        return jsonResp({ ok: false, error: 'Invalid or expired verification code.' }, 401, cors);
      }
      await env.DB.prepare('UPDATE otp_codes SET used = 1 WHERE id = ?').bind(otp.id).run();

      let user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
      const welcomeCredits = Number(env.WELCOME_CREDITS || 0);
      if (!user) {
        const uid = `u_${randomHex(8)}`;
        await env.DB.prepare(
          'INSERT INTO users (id, email, balance_credits, welcome_granted, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
        )
          .bind(uid, email, welcomeCredits, now, now)
          .run();
        if (welcomeCredits > 0) {
          await env.DB.prepare(
            `INSERT INTO credit_ledger (id, user_id, delta, balance_after, kind, meta_json, created_at)
             VALUES (?, ?, ?, ?, 'welcome', ?, ?)`
          )
            .bind(`led_${randomHex(8)}`, uid, welcomeCredits, welcomeCredits, JSON.stringify({ note: 'Welcome trial credits' }), now)
            .run();
        }
        user = { id: uid, email, balance_credits: welcomeCredits };
      }

      const rawToken = `wpc_${randomHex(24)}`;
      const tokenHash = await sha256Hex(rawToken);
      await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(tokenHash, user.id, now, now + SESSION_TTL_MS)
        .run();

      return jsonResp(
        {
          ok: true,
          token: rawToken,
          user: { id: user.id, email: user.email, balanceCredits: Number(user.balance_credits || 0) },
        },
        200,
        cors
      );
    }

    // 4. Current user balance + daily free pool status + recent ledger
    if (pathname === '/api/credits/me' && request.method === 'GET') {
      const user = await authenticateBearer(env, request);
      if (!user) return jsonResp({ ok: false, error: 'Unauthorized' }, 401, cors);
      const freePool = await getDailyFreeStatus(env, user.id);
      const ledgerRes = await env.DB.prepare(
        `SELECT id, delta, balance_after, kind, meta_json, created_at
         FROM credit_ledger WHERE user_id = ?
         ORDER BY created_at DESC LIMIT 12`
      )
        .bind(user.id)
        .all();
      return jsonResp(
        {
          ok: true,
          user: { id: user.id, email: user.email, balanceCredits: Number(user.balance_credits || 0) },
          freePool,
          ledger: (ledgerRes.results || []).map((r) => ({
            id: r.id,
            delta: Number(r.delta),
            balanceAfter: Number(r.balance_after),
            kind: r.kind,
            createdAt: Number(r.created_at),
          })),
        },
        200,
        cors
      );
    }

    // 5. Create Creem One-Time Checkout Session
    if (pathname === '/api/credits/checkout' && request.method === 'POST') {
      const user = await authenticateBearer(env, request);
      if (!user) return jsonResp({ ok: false, error: 'Please sign in first.' }, 401, cors);

      const body = await request.json().catch(() => ({}));
      const packs = getCreditPacks(env);
      const pack = packs[String(body.packId || '')];
      if (!pack) return jsonResp({ ok: false, error: 'Unknown credit pack.' }, 400, cors);
      if (!env.CREEM_API_KEY || !pack.productId) {
        return jsonResp({ ok: false, error: 'Creem checkout is not configured yet on this gateway.' }, 503, cors);
      }

      const orderId = `ord_${randomHex(10)}`;
      const now = Date.now();
      await env.DB.prepare(
        `INSERT INTO credit_orders (id, user_id, pack_id, credits, price_cents, provider, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'creem', 'pending', ?)`
      )
        .bind(orderId, user.id, pack.id, pack.credits, pack.priceCents, now)
        .run();

      const returnUrl = sanitizeReturnUrl(body.returnUrl, env.SITE_URL || 'https://whypen.lemmapen.com');
      const creemRes = await fetch(`${creemApiBase(env)}/v1/checkouts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': env.CREEM_API_KEY,
        },
        body: JSON.stringify({
          product_id: pack.productId,
          request_id: orderId,
          success_url: `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}credits_paid=1`,
          customer: { email: user.email },
          metadata: { orderId, userId: user.id, packId: pack.id, credits: String(pack.credits) },
        }),
      });
      const creemJson = await creemRes.json().catch(() => ({}));
      if (!creemRes.ok || !creemJson?.checkout_url) {
        await env.DB.prepare("UPDATE credit_orders SET status = 'failed' WHERE id = ?").bind(orderId).run();
        return jsonResp(
          { ok: false, error: creemJson?.message || `Creem checkout error (HTTP ${creemRes.status})` },
          502,
          cors
        );
      }

      await env.DB.prepare('UPDATE credit_orders SET provider_checkout_id = ? WHERE id = ?')
        .bind(String(creemJson.id || ''), orderId)
        .run();

      return jsonResp({ ok: true, orderId, checkoutUrl: creemJson.checkout_url }, 200, cors);
    }

    // 6. Creem Webhook (HMAC-SHA256 verified + idempotent credit grant)
    if (pathname === '/api/webhooks/creem' && request.method === 'POST') {
      const rawBody = await request.text();
      const sig = request.headers.get('creem-signature') || request.headers.get('x-creem-signature') || '';
      const out = await handleCreemWebhook(env, rawBody, sig);
      return jsonResp(out.body, out.status, cors);
    }

    // 7. Metered AI Proxy Endpoint
    //    Tier 1 (Paid Credits): atomic balance deduction -> premium upstream API (DeepSeek / Gemini / OpenRouter)
    //    Tier 2 (0 Paid Credits): daily free pool on Cloudflare Workers AI (10,000 free Neurons/day; stops when exhausted!)
    if (pathname === '/api/ai/complete' && request.method === 'POST') {
      const user = await authenticateBearer(env, request);
      if (!user) return jsonResp({ ok: false, error: 'Please sign in to WhyPen Credits first.' }, 401, cors);

      const body = await request.json().catch(() => ({}));
      const effort = ['low', 'medium', 'high'].includes(String(body.effort || '').toLowerCase())
        ? String(body.effort).toLowerCase()
        : 'medium';
      const systemPrompt = String(body.systemPrompt || '');
      const userPrompt = String(body.userPrompt || '');
      if (!userPrompt.trim()) {
        return jsonResp({ ok: false, error: 'userPrompt is required.' }, 400, cors);
      }

      const totalChars = systemPrompt.length + userPrompt.length;
      if (totalChars > MAX_CHARS_BY_EFFORT[effort]) {
        return jsonResp({ ok: false, error: `Prompt exceeds the ${MAX_CHARS_BY_EFFORT[effort].toLocaleString()}-character limit.` }, 413, cors);
      }

      const reserve = computeDynamicReserve(effort, totalChars);
      const now = Date.now();

      // Atomic conditional balance deduction for Paid Tier
      const reserveRes = await env.DB.prepare(
        `UPDATE users
         SET balance_credits = balance_credits - ?, updated_at = ?
         WHERE id = ? AND balance_credits >= ?`
      )
        .bind(reserve, now, user.id, reserve)
        .run();

      // If user has no paid credits left, fall back to the $0/day Cloudflare Workers AI free daily pool!
      if (!reserveRes.meta?.changes) {
        if (Number(user.balance_credits || 0) > 0 && Number(user.balance_credits || 0) < reserve) {
          return jsonResp(
            {
              ok: false,
              code: 'insufficient_credits',
              error: `This request requires at least ${reserve} credits (you have ${Number(user.balance_credits || 0)}).`,
              balanceCredits: Number(user.balance_credits || 0),
            },
            402,
            cors
          );
        }
        if (totalChars > 16_000) {
          return jsonResp(
            { ok: false, code: 'insufficient_credits', error: 'Free daily trial supports prompts up to 16,000 characters.' },
            402,
            cors
          );
        }
        const freeAttempt = await tryConsumeDailyFreeCall(env, user.id);
        if (!freeAttempt.ok) {
          const msg =
            freeAttempt.reason === 'global_exhausted'
              ? 'Today’s shared free Cloudflare AI pool is exhausted (resets daily at 00:00 UTC). Buy a Credit Pack or use your own Local CLI / API Key to continue.'
              : 'You have used your free daily tries for today (resets at 00:00 UTC). Buy a Credit Pack or use Local CLI / API Key to continue.';
          return jsonResp(
            {
              ok: false,
              code: 'daily_free_exhausted',
              reason: freeAttempt.reason,
              error: msg,
              balanceCredits: Number(user.balance_credits || 0),
              freePool: freeAttempt.status,
            },
            402,
            cors
          );
        }

        try {
          const cfOut = await runCloudflareFreeCompletion(env, { systemPrompt, userPrompt, effort });
          return jsonResp(
            {
              ok: true,
              tier: 'free_cf',
              text: cfOut.text,
              modelUsed: cfOut.modelUsed,
              creditsUsed: 0,
              balanceAfter: Number(user.balance_credits || 0),
              freePool: freeAttempt.status,
            },
            200,
            cors
          );
        } catch (cfErr) {
          await refundDailyFreeCall(env, user.id);
          const errStr = String(cfErr?.message || cfErr);
          const isNeuronLimit = /neuron|quota|limit|429|exhausted/i.test(errStr);
          return jsonResp(
            {
              ok: false,
              code: isNeuronLimit ? 'daily_free_exhausted' : 'cf_ai_error',
              error: isNeuronLimit
                ? 'Today’s Cloudflare free AI Neurons are exhausted (resets at 00:00 UTC). Buy a Credit Pack or switch to Local CLI / API Key.'
                : `Free AI pool error: ${errStr}`,
              balanceCredits: Number(user.balance_credits || 0),
            },
            isNeuronLimit ? 402 : 502,
            cors
          );
        }
      }

      if (!env.UPSTREAM_API_KEY) {
        // Refund reserved credits if upstream key isn't configured
        await env.DB.prepare('UPDATE users SET balance_credits = balance_credits + ?, updated_at = ? WHERE id = ?')
          .bind(reserve, Date.now(), user.id)
          .run();
        return jsonResp({ ok: false, error: 'Upstream AI key is not configured on this gateway.' }, 503, cors);
      }

      const modelMap = {
        low: env.MODEL_LOW || 'gpt-4o-mini',
        medium: env.MODEL_MEDIUM || 'gpt-4o-mini',
        high: env.MODEL_HIGH || 'gpt-4o',
      };
      const model = modelMap[effort];
      const upstreamBase = String(env.UPSTREAM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');

      try {
        const upRes = await fetch(`${upstreamBase}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.UPSTREAM_API_KEY}`,
          },
          body: JSON.stringify({
            model,
            temperature: effort === 'high' ? 0.5 : 0.65,
            max_tokens: effort === 'high' ? 3200 : 2048,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        const upJson = await upRes.json().catch(() => ({}));
        if (!upRes.ok) {
          throw new Error(upJson?.error?.message || `Upstream AI error (HTTP ${upRes.status})`);
        }

        const text = String(upJson?.choices?.[0]?.message?.content || '');
        const usage = upJson?.usage || {};
        const actualUsed = computeCreditsUsed({
          effort,
          promptTokens: usage.prompt_tokens || 0,
          completionTokens: usage.completion_tokens || 0,
        });

        // Reconcile difference between reserved amount and actual cost (never drive below 0)
        const diff = reserve - actualUsed; // positive = refund excess; negative = extra charge
        if (diff > 0) {
          await env.DB.prepare('UPDATE users SET balance_credits = balance_credits + ?, updated_at = ? WHERE id = ?')
            .bind(diff, Date.now(), user.id)
            .run();
        } else if (diff < 0) {
          await env.DB.prepare(
            'UPDATE users SET balance_credits = MAX(0, balance_credits + ?), updated_at = ? WHERE id = ?'
          )
            .bind(diff, Date.now(), user.id)
            .run();
        }

        const updatedUser = await env.DB.prepare('SELECT balance_credits FROM users WHERE id = ?')
          .bind(user.id)
          .first();
        const balanceAfter = Number(updatedUser?.balance_credits || 0);

        await env.DB.prepare(
          `INSERT INTO credit_ledger (id, user_id, delta, balance_after, kind, meta_json, created_at)
           VALUES (?, ?, ?, ?, 'ai_usage', ?, ?)`
        )
          .bind(
            `led_${randomHex(8)}`,
            user.id,
            -actualUsed,
            balanceAfter,
            JSON.stringify({
              effort,
              model,
              promptTokens: usage.prompt_tokens || 0,
              completionTokens: usage.completion_tokens || 0,
            }),
            Date.now()
          )
          .run();

        return jsonResp(
          {
            ok: true,
            text,
            modelUsed: model,
            creditsUsed: actualUsed,
            balanceAfter,
          },
          200,
          cors
        );
      } catch (err) {
        // Automatic full refund on upstream failure!
        await env.DB.prepare('UPDATE users SET balance_credits = balance_credits + ?, updated_at = ? WHERE id = ?')
          .bind(reserve, Date.now(), user.id)
          .run();
        return jsonResp({ ok: false, error: err?.message || 'Upstream AI call failed (credits refunded).' }, 502, cors);
      }
    }

    return jsonResp({ ok: false, error: 'Not found' }, 404, cors);
  },
};
