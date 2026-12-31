// OpenRouter OAuth 2.0 PKCE (Zero-Backend, Pure Frontend One-Click Sign-In)
// Docs: https://openrouter.ai/docs/use-cases/oauth-pkce

const PKCE_VERIFIER_KEY = 'whypen_or_pkce_verifier_v1';

export const OPENROUTER_FREE_MODEL = 'openrouter/free';

export const OPENROUTER_PRESET_MODELS = [
  { id: 'openrouter/free', label: 'Free Models Router ($0 / Free Tier)' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast & Cheap)' },
  { id: 'deepseek/deepseek-chat-v3-0324', label: 'DeepSeek V3' },
  { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4' },
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini' },
];

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generatePkcePair() {
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = toBase64Url(randomBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

export async function startOpenRouterOAuth() {
  if (!window.crypto?.subtle) {
    throw new Error('OpenRouter OAuth requires HTTPS or localhost (Web Crypto API).');
  }
  const { verifier, challenge } = await generatePkcePair();
  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);

  const callbackUrl = `${location.origin}${location.pathname}`;
  const authUrl =
    `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}` +
    `&code_challenge=${encodeURIComponent(challenge)}` +
    `&code_challenge_method=S256`;
  location.href = authUrl;
}

export async function handleOpenRouterOAuthCallback() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  if (!code) return null;

  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  // Clean `?code=...` from the URL immediately so reloads never replay a stale code
  params.delete('code');
  const cleanSearch = params.toString();
  const cleanUrl = `${location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${location.hash || ''}`;
  history.replaceState({}, '', cleanUrl);

  if (!verifier) {
    return { ok: false, error: 'Missing PKCE verifier in session. Please click Sign in with OpenRouter again.' };
  }
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);

  try {
    const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code,
        code_verifier: verifier,
        code_challenge_method: 'S256',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.key) {
      return {
        ok: false,
        error: data?.error?.message || data?.error || `OpenRouter key exchange failed (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      key: String(data.key),
      userId: String(data.user_id || ''),
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Network error while exchanging OpenRouter authorization code.',
    };
  }
}

export function maskApiKey(key) {
  const s = String(key || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••••';
  return `${s.slice(0, 8)}••••${s.slice(-4)}`;
}
