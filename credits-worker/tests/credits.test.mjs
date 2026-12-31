// Unit tests for WhyPen Credits Gateway (HMAC verification, idempotent webhook, credit pricing)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  computeCreditsUsed,
  verifyCreemSignature,
  handleCreemWebhook,
  getCreditPacks,
  tryConsumeDailyFreeCall,
} from '../src/worker.js';

function createMockDb() {
  const users = new Map([['u_1', { id: 'u_1', email: 'a@b.com', balance_credits: 150 }]]);
  const orders = new Map([
    [
      'ord_1',
      {
        id: 'ord_1',
        user_id: 'u_1',
        pack_id: 'starter',
        credits: 3000,
        price_cents: 300,
        status: 'pending',
      },
    ],
  ]);
  const ledger = [];
  const dailyFree = new Map(); // `${day}::${scope}` -> count

  return {
    users,
    orders,
    ledger,
    dailyFree,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('FROM credit_orders WHERE id = ?')) return orders.get(args[0]) || null;
              if (sql.includes('SELECT balance_credits FROM users WHERE id = ?')) return users.get(args[0]) || null;
              if (sql.includes('FROM daily_free_usage WHERE day = ? AND scope = ?')) {
                const k = `${args[0]}::${args[1]}`;
                return dailyFree.has(k) ? { used_calls: dailyFree.get(k) } : null;
              }
              return null;
            },
            async run() {
              if (sql.includes("UPDATE credit_orders") && sql.includes("status = 'pending'")) {
                const [, , orderId] = args;
                const ord = orders.get(orderId);
                if (ord && ord.status === 'pending') {
                  ord.status = 'paid';
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (sql.includes('UPDATE users SET balance_credits = balance_credits + ?')) {
                const [delta, , uid] = args;
                const u = users.get(uid);
                if (u) u.balance_credits += delta;
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT INTO credit_ledger')) {
                ledger.push(args);
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT OR IGNORE INTO daily_free_usage')) {
                const k = `${args[0]}::${args[1]}`;
                if (!dailyFree.has(k)) dailyFree.set(k, 0);
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE daily_free_usage SET used_calls = used_calls + 1')) {
                const [day, scope, limit] = args;
                const k = `${day}::${scope}`;
                const cur = dailyFree.get(k) || 0;
                if (cur < limit) {
                  dailyFree.set(k, cur + 1);
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (sql.includes('UPDATE daily_free_usage SET used_calls = MAX(0, used_calls - 1)')) {
                const [day, scope] = args;
                const k = `${day}::${scope}`;
                dailyFree.set(k, Math.max(0, (dailyFree.get(k) || 0) - 1));
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
}

async function main() {
  // 1. Pricing math sanity
  const lowCost = computeCreditsUsed({ effort: 'low', promptTokens: 2000, completionTokens: 600 });
  const highCost = computeCreditsUsed({ effort: 'high', promptTokens: 4000, completionTokens: 1500 });
  assert.ok(lowCost >= 4 && lowCost < highCost, `Expected low (${lowCost}) < high (${highCost})`);

  // 2. Pack catalog
  const packs = getCreditPacks({});
  assert.equal(packs.starter.credits, 3000);
  assert.equal(packs.standard.credits, 10000);
  assert.equal(packs.pro.credits, 30000);

  // 3. Creem HMAC-SHA256 verification
  const secret = 'whsec_test_secret_123';
  const payload = JSON.stringify({
    eventType: 'checkout.completed',
    object: { id: 'chk_99', metadata: { orderId: 'ord_1' } },
  });
  const goodSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  assert.equal(await verifyCreemSignature(payload, goodSig, secret), true);
  assert.equal(await verifyCreemSignature(payload, 'deadbeef', secret), false);

  // 4. Webhook idempotency (second delivery MUST NOT double-credit!)
  const db = createMockDb();
  const env = { DB: db, CREEM_WEBHOOK_SECRET: secret };
  const first = await handleCreemWebhook(env, payload, goodSig);
  assert.equal(first.status, 200);
  assert.equal(first.body.credited, 3000);
  assert.equal(db.users.get('u_1').balance_credits, 3150);
  assert.equal(db.ledger.length, 1);

  const dup = await handleCreemWebhook(env, payload, goodSig);
  assert.equal(dup.status, 200);
  assert.equal(dup.body.duplicate, true);
  assert.equal(db.users.get('u_1').balance_credits, 3150);
  assert.equal(db.ledger.length, 1);

  // 5. Bad signature rejected with 401
  const bad = await handleCreemWebhook(env, payload, 'invalid_sig');
  assert.equal(bad.status, 401);

  // 6. Daily free Cloudflare AI pool enforces per-user & global caps cleanly (zero bill risk!)
  const freeEnv = {
    DB: db,
    AI: { run: async () => ({ response: 'ok' }) },
    FREE_DAILY_GLOBAL_CALLS: '3',
    FREE_DAILY_PER_USER_CALLS: '2',
  };
  assert.equal((await tryConsumeDailyFreeCall(freeEnv, 'u_1')).ok, true);
  assert.equal((await tryConsumeDailyFreeCall(freeEnv, 'u_1')).ok, true);
  const userBlocked = await tryConsumeDailyFreeCall(freeEnv, 'u_1');
  assert.equal(userBlocked.ok, false);
  assert.equal(userBlocked.reason, 'user_exhausted');
  assert.equal((await tryConsumeDailyFreeCall(freeEnv, 'u_2')).ok, true);
  const globalBlocked = await tryConsumeDailyFreeCall(freeEnv, 'u_3');
  assert.equal(globalBlocked.ok, false);
  assert.equal(globalBlocked.reason, 'global_exhausted');

  console.log('All 6 WhyPen Credits Gateway unit tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
