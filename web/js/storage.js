// Local-First Dual Storage Adapter
//   1. Browser localStorage (works offline everywhere, including mobile)
//   2. Optional Chrome/Edge Local Folder sync via File System Access API (.md files)
//   3. Automatic Local CLI Bridge sync when running via `npx github:LemmaPen/WhyPen` (reads/writes real .md files)

import { getInitialHandbooks, getDefaultProfile } from './demo-data.js';
import { getCurrentLang, t } from './i18n.js';

const STORAGE_KEYS = {
  handbooks: 'whypen_handbooks_v1',
  settings: 'whypen_settings_v1',
  profile: 'whypen_profile_v1',
  recent: 'whypen_recent_v1',
  theme: 'whypen_theme_v1',
  topicsHidden: 'whypen_topics_hidden_v1',
  usage: 'whypen_usage_v1',
};

export const DEFAULT_SETTINGS = {
  provider: 'credits', // credits | openrouter | openai | gemini | bridge | ollama
  effort: 'auto', // auto | low | medium | high
  creditsGatewayUrl: 'https://collab.lemmapen.com',
  creditsToken: '',
  creditsEmail: '',
  creditsBalance: null,
  creditsRemember: true,
  bridgeCli: 'auto',
  bridgeModel: '',
  openrouterApiKey: '',
  openrouterModel: 'openrouter/free',
  openaiBaseUrl: 'https://api.deepseek.com/v1',
  openaiApiKey: '',
  openaiModel: 'deepseek-chat',
  geminiApiKey: '',
  geminiModel: 'gemini-3-flash-preview',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen2.5:7b',
};

let _dirHandle = null;
let _bridgeInfo = null; // { available, token, notebooksDir, clis: [...] }
let _bridgeProbeStatus = { blockedByLna: false };

export function slugify(text, fallback = 'handbook') {
  const s = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || fallback;
}

export function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function splitSectionPath(raw) {
  return String(raw || '')
    .split(/\s*[\/／>›]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function serializeHandbookToMarkdown(hb, lang = getCurrentLang(), opts = {}) {
  const {
    keepHierarchy = true,
    includeOrigins = true,
    includeThoughts = true,
  } = opts || {};
  const isZh = lang === 'zh';
  const lines = [
    '---',
    `id: ${hb.id || 'merged'}`,
    `title: ${JSON.stringify(hb.title || 'Untitled Handbook')}`,
    `emoji: ${JSON.stringify(hb.emoji || '📘')}`,
    `description: ${JSON.stringify(hb.description || '')}`,
    `updatedAt: ${hb.updatedAt || todayStr()}`,
    `generator: WhyPen (by LemmaPen)`,
    '---',
    '',
    `# ${hb.emoji ? hb.emoji + ' ' : ''}${hb.title}`,
    '',
  ];

  if (hb.description) {
    lines.push(`> ${hb.description}`, '');
  }

  let prevPath = [];
  for (const unit of hb.units || []) {
    const segs = keepHierarchy ? splitSectionPath(unit.section) : [];
    if (keepHierarchy && segs.length) {
      let common = 0;
      while (common < prevPath.length && common < segs.length && prevPath[common] === segs[common]) {
        common++;
      }
      for (let d = common; d < segs.length; d++) {
        const hashes = '#'.repeat(Math.min(5, d + 2));
        lines.push(`${hashes} ${segs[d]}`, '');
      }
      prevPath = segs;
    } else if (!keepHierarchy) {
      prevPath = [];
    }

    const titleHashes = '#'.repeat(Math.min(6, segs.length + 2));
    lines.push(`${titleHashes} ${unit.title}`, '');
    const meta = [];
    if (unit.domain) meta.push(`${t('mdMetaLens', {}, lang)}${unit.domain}`);
    if (unit.updatedAt) meta.push(`${t('mdMetaUpdated', {}, lang)}${unit.updatedAt}`);
    if (meta.length) {
      lines.push(`_${meta.join(' · ')}_`, '');
    }
    if (includeOrigins && Array.isArray(unit.origins) && unit.origins.length) {
      for (const q of unit.origins) {
        lines.push(`- **${t('originBadge', {}, lang)}**: ${q}`);
      }
      lines.push('');
    }
    if (unit.body) {
      lines.push(unit.body.trim(), '');
    }
    if (includeThoughts && unit.thought && unit.thought.trim()) {
      lines.push(`> **${t('thoughtLabel', {}, lang)}**`, ...unit.thought.trim().split('\n').map((l) => `> ${l}`), '');
    }
    lines.push('---', '');
  }

  return lines.join('\n').trim() + '\n';
}

function safeJsonParse(raw, fallback) {
  try {
    const v = JSON.parse(raw);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

const SESSION_CREDITS_TOKEN_KEY = 'whypen_session_credits_token_v1';

export function loadSettings() {
  const saved = safeJsonParse(localStorage.getItem(STORAGE_KEYS.settings), {});
  const merged = { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  if (!merged.provider || merged.provider === 'demo') {
    merged.provider = 'credits';
  }
  // Auto-migrate placeholder gateway URL to live shared LemmaPen gateway
  if (!merged.creditsGatewayUrl || merged.creditsGatewayUrl.includes('credits.whypen.lemmapen.com')) {
    merged.creditsGatewayUrl = 'https://collab.lemmapen.com';
  }
  if (!merged.creditsToken) {
    try {
      const sessTok = sessionStorage.getItem(SESSION_CREDITS_TOKEN_KEY);
      if (sessTok) merged.creditsToken = sessTok;
    } catch {}
  }
  return merged;
}

export function saveSettings(next) {
  const merged = { ...DEFAULT_SETTINGS, ...next };
  const toPersist = { ...merged };
  if (merged.creditsRemember === false) {
    // Session-only login: keep token in sessionStorage, do NOT persist to localStorage
    try {
      if (merged.creditsToken) sessionStorage.setItem(SESSION_CREDITS_TOKEN_KEY, merged.creditsToken);
      else sessionStorage.removeItem(SESSION_CREDITS_TOKEN_KEY);
    } catch {}
    toPersist.creditsToken = '';
  } else {
    try { sessionStorage.removeItem(SESSION_CREDITS_TOKEN_KEY); } catch {}
  }
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(toPersist));
  return merged;
}

export function loadProfile(lang = getCurrentLang()) {
  const saved = safeJsonParse(localStorage.getItem(STORAGE_KEYS.profile), null);
  if (saved && typeof saved === 'object') {
    return {
      summary: String(saved.summary || ''),
      fluent: Array.isArray(saved.fluent) ? saved.fluent : [],
      working: Array.isArray(saved.working) ? saved.working : [],
      unfamiliar: Array.isArray(saved.unfamiliar) ? saved.unfamiliar : [],
    };
  }
  return getDefaultProfile(lang);
}

export function saveProfile(profile) {
  localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
}

function normalizeRecentEntry(item, idx = 0) {
  if (typeof item === 'string') {
    const q = item.trim();
    if (!q) return null;
    return {
      id: `chat-${idx}-${q.slice(0, 12)}`,
      question: q,
      updatedAt: todayStr(),
      archived: false,
      exploration: null,
    };
  }
  if (item && typeof item === 'object' && typeof item.question === 'string' && item.question.trim()) {
    return {
      id: String(item.id || `chat-${Date.now()}-${idx}`),
      question: item.question.trim(),
      updatedAt: String(item.updatedAt || todayStr()),
      archived: Boolean(item.archived),
      exploration: item.exploration && typeof item.exploration === 'object' ? item.exploration : null,
    };
  }
  return null;
}

export function loadRecentQuestions() {
  const arr = safeJsonParse(localStorage.getItem(STORAGE_KEYS.recent), []);
  if (!Array.isArray(arr)) return [];
  return arr.map((item, idx) => normalizeRecentEntry(item, idx)).filter(Boolean).slice(0, 30);
}

export function saveRecentQuestions(list) {
  const clean = (list || [])
    .map((item, idx) => normalizeRecentEntry(item, idx))
    .filter(Boolean)
    .slice(0, 30);
  try {
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(clean));
  } catch {
    // If localStorage quota is tight, strip cached explorations on older entries
    const slim = clean.map((c, i) => (i < 6 ? c : { ...c, exploration: null }));
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(slim));
  }
}

export function loadTopicsHidden() {
  return localStorage.getItem(STORAGE_KEYS.topicsHidden) === '1';
}

export function saveTopicsHidden(hidden) {
  localStorage.setItem(STORAGE_KEYS.topicsHidden, hidden ? '1' : '0');
}

export function loadUsageStats() {
  const today = todayStr();
  const raw = safeJsonParse(localStorage.getItem(STORAGE_KEYS.usage), null);
  const base = raw && typeof raw === 'object' ? raw : {};
  const isToday = base.todayDate === today;
  return {
    todayDate: today,
    todayQuestions: isToday ? Number(base.todayQuestions || 0) : 0,
    totalQuestions: Number(base.totalQuestions || 0),
    totalFollowUps: Number(base.totalFollowUps || 0),
    estTokens: Number(base.estTokens || 0),
  };
}

export function recordUsageEvent({ kind = 'explore', estTokens = 1600 } = {}) {
  const stats = loadUsageStats();
  if (kind === 'explore') {
    stats.todayQuestions += 1;
    stats.totalQuestions += 1;
  } else {
    stats.totalFollowUps += 1;
  }
  stats.estTokens += Math.max(0, Number(estTokens || 0));
  localStorage.setItem(STORAGE_KEYS.usage, JSON.stringify(stats));
  return stats;
}

export function loadTheme() {
  return localStorage.getItem(STORAGE_KEYS.theme) || 'light';
}

export function saveTheme(theme) {
  localStorage.setItem(STORAGE_KEYS.theme, theme);
}

async function probeBridgeAt(baseUrl, timeoutMs = 950) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : 0;
  const started = Date.now();
  try {
    const res = await fetch(`${baseUrl}/api/health`, {
      cache: 'no-store',
      signal: ctrl?.signal,
    });
    if (!res.ok) return { info: null, errorType: 'http' };
    const data = await res.json();
    if (data && data.ok && data.app === 'whypen-bridge') {
      return { info: { ...data, baseUrl }, errorType: '' };
    }
    return { info: null, errorType: 'invalid' };
  } catch (err) {
    const elapsed = Date.now() - started;
    const isAbort = err?.name === 'AbortError';
    return { info: null, errorType: isAbort ? 'timeout' : 'network', elapsed };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function isLoopbackPermissionDenied() {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return false;
    const status = await navigator.permissions.query({ name: 'local-network-access' });
    return status?.state === 'denied';
  } catch {
    return false;
  }
}

export async function detectLocalBridge({ manual = false } = {}) {
  _bridgeInfo = null;
  _bridgeProbeStatus = { blockedByLna: false };
  // 1. Try same-origin first (e.g. opened directly at http://127.0.0.1:3876)
  if (location.protocol !== 'file:') {
    const sameOrigin = await probeBridgeAt('', 800);
    if (sameOrigin.info) {
      _bridgeInfo = sameOrigin.info;
      return _bridgeInfo;
    }
  }
  // 2. Auto-discover running WhyPen Helper on 127.0.0.1:3876 from public web (e.g. https://whypen.lemmapen.com)
  // Give manual clicks a longer timeout so users have time to click Allow in Chrome/Edge's Local Network Access prompt.
  const localHelper = await probeBridgeAt('http://127.0.0.1:3876', manual ? 12000 : 950);
  if (localHelper.info) {
    _bridgeInfo = localHelper.info;
    return _bridgeInfo;
  }
  if (location.protocol === 'https:') {
    const denied = await isLoopbackPermissionDenied();
    if (denied || (manual && localHelper.errorType === 'network' && (localHelper.elapsed || 0) < 250)) {
      _bridgeProbeStatus = { blockedByLna: true };
    }
  }
  return null;
}

export function getBridgeLastProbeStatus() {
  return _bridgeProbeStatus;
}

export function getBridgeInfo() {
  return _bridgeInfo;
}

export function isUntouchedDemoHandbooks(handbooks) {
  if (!Array.isArray(handbooks) || handbooks.length !== 2) return false;
  if (handbooks.every((h) => h && h.isDemoSeed === true)) return true;
  // Recognize legacy v0.1 untouched seed handbooks before `isDemoSeed` was added
  const ids = handbooks.map((h) => h?.id).join(',');
  if (ids !== 'hb-kitchen,hb-society') return false;
  const u1 = (handbooks[0].units || []).map((u) => u?.id).join(',');
  const u2 = (handbooks[1].units || []).map((u) => u?.id).join(',');
  return u1 === 'u-veg-water,u-oil-film' && u2 === 'u-symbol-consumption,u-signaling';
}

export async function loadHandbooks(lang = getCurrentLang()) {
  if (_bridgeInfo?.available) {
    try {
      const base = _bridgeInfo.baseUrl || '';
      const res = await fetch(`${base}/api/handbooks`, {
        headers: _bridgeInfo.token ? { 'X-WhyPen-Token': _bridgeInfo.token } : {},
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.handbooks) && data.handbooks.length > 0) {
          if (isUntouchedDemoHandbooks(data.handbooks) && data.handbooks[0].demoLang !== lang) {
            const localized = getInitialHandbooks(lang);
            localStorage.setItem(STORAGE_KEYS.handbooks, JSON.stringify(localized));
            return localized;
          }
          localStorage.setItem(STORAGE_KEYS.handbooks, JSON.stringify(data.handbooks));
          return data.handbooks;
        }
      }
    } catch {}
  }

  const saved = safeJsonParse(localStorage.getItem(STORAGE_KEYS.handbooks), null);
  if (Array.isArray(saved) && saved.length > 0) {
    if (isUntouchedDemoHandbooks(saved) && saved[0].demoLang !== lang) {
      const localized = getInitialHandbooks(lang);
      localStorage.setItem(STORAGE_KEYS.handbooks, JSON.stringify(localized));
      return localized;
    }
    return saved;
  }
  const initial = getInitialHandbooks(lang);
  localStorage.setItem(STORAGE_KEYS.handbooks, JSON.stringify(initial));
  return initial;
}

export async function persistHandbooks(handbooks) {
  localStorage.setItem(STORAGE_KEYS.handbooks, JSON.stringify(handbooks));

  if (_bridgeInfo?.available) {
    try {
      const base = _bridgeInfo.baseUrl || '';
      await fetch(`${base}/api/handbooks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(_bridgeInfo.token ? { 'X-WhyPen-Token': _bridgeInfo.token } : {}),
        },
        body: JSON.stringify({
          handbooks,
          markdownFiles: handbooks.map((hb) => ({
            filename: `${hb.slug || slugify(hb.title, hb.id)}.md`,
            content: serializeHandbookToMarkdown(hb),
          })),
        }),
      });
    } catch {}
  }

  if (_dirHandle) {
    for (const hb of handbooks) {
      await writeHandbookToBoundFolder(hb).catch(() => {});
    }
  }
}

export async function resetDemoHandbooks(lang = getCurrentLang()) {
  const fresh = getInitialHandbooks(lang);
  await persistHandbooks(fresh);
  return fresh;
}

export function canBindLocalFolder() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function getBoundFolderName() {
  if (_bridgeInfo?.available) return _bridgeInfo.notebooksDir || 'Local Dir';
  return _dirHandle ? _dirHandle.name : '';
}

export async function bindLocalFolder(handbooks) {
  if (!canBindLocalFolder()) {
    throw new Error('Your browser does not support direct local folder binding. Use desktop Chrome / Edge or run `npx github:LemmaPen/WhyPen`.');
  }
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  _dirHandle = handle;
  for (const hb of handbooks) {
    await writeHandbookToBoundFolder(hb);
  }
  return handle.name;
}

async function writeHandbookToBoundFolder(hb) {
  if (!_dirHandle) return;
  const filename = `${hb.slug || slugify(hb.title, hb.id)}.md`;
  const fileHandle = await _dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(serializeHandbookToMarkdown(hb));
  await writable.close();
}
