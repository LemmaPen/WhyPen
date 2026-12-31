#!/usr/bin/env node
/**
 * WhyPen Local CLI Bridge & Static Server (Zero External Dependencies)
 *
 * - Serves the exact same `web/` static app on 127.0.0.1
 * - Auto-detects locally installed AI CLIs (`claude`, `codex`, `gemini`, `agy`)
 *   so users can use their existing subscriptions with ZERO API keys
 * - Reads & writes clean `.md` handbooks directly into a local folder
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT_DIR, 'web');
const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    return String(pkg?.version || '0.1.0');
  } catch {
    return '0.1.0';
  }
})();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function parseArgs(argv) {
  const opts = {
    port: 3876,
    dir: path.join(os.homedir(), 'WhyPen-Notebooks'),
    open: true,
    tray: false,
    allowOrigins: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--port' || a === '-p') && argv[i + 1]) {
      opts.port = Number(argv[++i]) || 3876;
    } else if ((a === '--dir' || a === '-d') && argv[i + 1]) {
      opts.dir = path.resolve(argv[++i]);
    } else if (a === '--no-open') {
      opts.open = false;
    } else if (a === '--tray') {
      opts.tray = true;
      opts.open = false;
    } else if (a === '--allow-origin' && argv[i + 1]) {
      opts.allowOrigins.push(String(argv[++i]).trim());
    }
  }
  return opts;
}

function isOriginAllowed(origin, extraOrigins = []) {
  if (!origin) return true; // Same-origin or direct non-browser request
  if (extraOrigins.includes(origin)) return true;
  try {
    const u = new URL(origin);
    if (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
    ) {
      return true;
    }
    if (
      u.protocol === 'https:' &&
      (u.hostname === 'lemmapen.com' || u.hostname.endsWith('.lemmapen.com'))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function buildCorsHeaders(req, extraOrigins = []) {
  const origin = req.headers.origin;
  const headers = {};
  if (origin && isOriginAllowed(origin, extraOrigins)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-WhyPen-Token';
    headers['Access-Control-Allow-Private-Network'] = 'true';
  }
  return headers;
}

function findNewestBinaryInSubdirs(parentDir, filename) {
  try {
    if (!parentDir || !fs.existsSync(parentDir)) return [];
    const entries = fs.readdirSync(parentDir, { withFileTypes: true });
    const hits = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const cand = path.join(parentDir, ent.name, filename);
      if (fs.existsSync(cand)) {
        let mtime = 0;
        try { mtime = fs.statSync(cand).mtimeMs || 0; } catch {}
        hits.push({ cand, mtime });
      }
    }
    hits.sort((a, b) => b.mtime - a.mtime);
    return hits.map((h) => h.cand);
  } catch {
    return [];
  }
}

function findExtraBinaryPaths(cmd) {
  const home = os.homedir();
  const list = [];
  const nodeBinDir = path.dirname(process.execPath);

  if (process.platform === 'win32') {
    const la = process.env.LOCALAPPDATA || '';
    const app = process.env.APPDATA || '';
    const commonDirs = [
      nodeBinDir,
      app ? path.join(app, 'npm') : '',
      la ? path.join(la, 'pnpm') : '',
      path.join(home, '.local', 'bin'),
      path.join(home, '.bun', 'bin'),
      path.join(home, '.cargo', 'bin'),
      'C:\\Program Files\\nodejs',
    ].filter(Boolean);

    if (cmd === 'agy') {
      if (la) list.push(path.join(la, 'agy', 'bin', 'agy.exe'), path.join(la, 'antigravity', 'bin', 'agy.exe'));
      list.push(path.join(home, '.antigravity', 'bin', 'agy.exe'));
    } else if (cmd === 'claude') {
      list.push(
        path.join(home, '.local', 'bin', 'claude.exe'),
        path.join(home, '.claude', 'bin', 'claude.exe'),
        path.join(home, '.claude', 'local', 'claude.exe')
      );
      if (la) list.push(...findNewestBinaryInSubdirs(path.join(la, 'AnthropicClaude'), 'claude.exe'));
    } else if (cmd === 'codex') {
      if (la) list.push(...findNewestBinaryInSubdirs(path.join(la, 'OpenAI', 'Codex', 'bin'), 'codex.exe'));
      list.push(path.join(home, '.codex', '.sandbox-bin', 'codex.exe'));
    }

    for (const dir of commonDirs) {
      list.push(path.join(dir, `${cmd}.exe`), path.join(dir, `${cmd}.cmd`));
    }
  } else {
    const extraDirs = [
      nodeBinDir,
      path.join(home, '.local', 'bin'),
      path.join(home, '.claude', 'local'),
      path.join(home, '.antigravity', 'bin'),
      path.join(home, '.npm-global', 'bin'),
      path.join(home, '.volta', 'bin'),
      path.join(home, '.bun', 'bin'),
      path.join(home, 'Library', 'pnpm'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
    ];
    for (const dir of extraDirs) {
      if (dir) list.push(path.join(dir, cmd));
    }
    const nvmRoot = path.join(home, '.nvm', 'versions', 'node');
    for (const sub of findNewestBinaryInSubdirs(nvmRoot, path.join('bin', cmd))) {
      list.push(sub);
    }
  }
  return list;
}

function isExecutableFile(cand) {
  try {
    if (!cand || !fs.existsSync(cand) || !fs.statSync(cand).isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(cand, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function commandExists(cmd) {
  const pathDirs = String(process.env.PATH || '')
    .split(path.delimiter)
    .map((s) => s.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);

  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathDirs) {
    for (const ext of exts) {
      const cand = path.join(dir, `${cmd}${ext}`);
      if (isExecutableFile(cand)) return cand;
    }
  }
  for (const cand of findExtraBinaryPaths(cmd)) {
    if (isExecutableFile(cand)) return cand;
  }
  return null;
}

function detectLocalClis() {
  const candidates = [
    { id: 'claude', label: 'Claude Code CLI', command: 'claude' },
    { id: 'codex', label: 'OpenAI Codex CLI', command: 'codex' },
    { id: 'gemini', label: 'Gemini CLI', command: 'gemini' },
    { id: 'agy', label: 'Antigravity CLI', command: 'agy' },
  ];
  const found = [];
  for (const c of candidates) {
    const resolved = commandExists(c.command);
    if (resolved) {
      found.push({ ...c, resolvedPath: resolved });
    }
  }
  return found;
}

function parseAgyStreamOutput(raw) {
  let finalResponse = null;
  const chunks = [];
  let resultError = '';
  for (const line of String(raw || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || !t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t);
      if (obj.event === 'step_update' && obj.step_update) {
        const su = obj.step_update;
        const stype = String(su.step_type || '');
        if (su.text_delta && (stype === '' || stype === 'agent_response')) {
          chunks.push(String(su.text_delta));
        }
      } else if (obj.event === 'result' && obj.result) {
        if (obj.result.response != null) finalResponse = String(obj.result.response);
        if (obj.result.error) resultError = String(obj.result.error);
      } else if (obj.response != null) {
        finalResponse = String(obj.response);
      }
    } catch {
      // Ignore non-JSON lines
    }
  }
  if (finalResponse !== null && finalResponse.trim()) return { text: finalResponse.trim(), error: '' };
  if (chunks.length) return { text: chunks.join('').trim(), error: '' };
  return { text: '', error: resultError };
}

function sanitizeModelName(model) {
  const s = String(model || '').trim();
  if (!s) return '';
  if (!/^[a-zA-Z0-9._:/-]{1,100}$/.test(s)) {
    throw new Error('Invalid model name.');
  }
  return s;
}

// Resolve npm-generated Windows .cmd shims directly to node + .js entrypoint so we never invoke cmd.exe (`shell: true`)
function resolveWindowsCmdShimToNode(cmdPath) {
  try {
    const content = fs.readFileSync(cmdPath, 'utf8');
    const m = content.match(/"%dp0%\\([^"\r\n]+\.(?:js|mjs|cjs))"/i) || content.match(/%~dp0\\([^\s"\r\n]+\.(?:js|mjs|cjs))/i);
    if (!m) return null;
    const scriptPath = path.resolve(path.dirname(cmdPath), m[1]);
    if (fs.existsSync(scriptPath) && fs.statSync(scriptPath).isFile()) {
      return { exe: process.execPath, prefixArgs: [scriptPath] };
    }
  } catch {
    // Fall through
  }
  return null;
}

function runCliCompletion({ cliId, model, effort = 'medium', systemPrompt, userPrompt, availableClis }) {
  return new Promise((resolve, reject) => {
    const chosen =
      cliId && cliId !== 'auto'
        ? availableClis.find((c) => c.id === cliId)
        : availableClis[0];

    if (!chosen) {
      reject(new Error('No supported local AI CLI detected (claude / codex / gemini / agy).'));
      return;
    }

    let cleanModel = '';
    try {
      cleanModel = sanitizeModelName(model);
    } catch (err) {
      reject(err);
      return;
    }

    const cleanEffort = ['low', 'medium', 'high'].includes(String(effort || '').toLowerCase())
      ? String(effort).toLowerCase()
      : 'medium';

    const combinedPrompt = `${systemPrompt}\n\n---\n\n${userPrompt}`;
    const rawBin = chosen.resolvedPath || chosen.command;
    let spawnBin = rawBin;
    let prefixArgs = [];

    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(rawBin)) {
      const resolvedNode = resolveWindowsCmdShimToNode(rawBin);
      if (resolvedNode) {
        spawnBin = resolvedNode.exe;
        prefixArgs = resolvedNode.prefixArgs;
      } else {
        reject(new Error(`Unsafe Windows batch shim cannot be invoked without a shell: ${path.basename(rawBin)}`));
        return;
      }
    }

    let args = [];
    let useStdin = false;

    if (chosen.id === 'claude') {
      // Pure text-only non-destructive invocation (no shell / file writes)
      args = ['-p', '--output-format', 'text', '--tools', ''];
      if (cleanModel) args.push('--model', cleanModel);
      useStdin = true;
    } else if (chosen.id === 'codex') {
      args = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '-c', `model_reasoning_effort=${cleanEffort}`, '-'];
      if (cleanModel) args.splice(1, 0, '-m', cleanModel);
      useStdin = true;
    } else if (chosen.id === 'gemini') {
      args = [];
      if (cleanModel) args.push('-m', cleanModel);
      useStdin = true;
    } else if (chosen.id === 'agy') {
      args = ['--sandbox', '--mode', 'plan', '--output-format', 'stream-json', '--effort', cleanEffort];
      if (cleanModel) args.push('--model', cleanModel);
      args.push('-p', combinedPrompt);
    }

    const isolatedCwd = path.join(os.tmpdir(), 'whypen-cli-sandbox');
    try { fs.mkdirSync(isolatedCwd, { recursive: true }); } catch {}

    const child = spawn(spawnBin, [...prefixArgs, ...args], {
      cwd: isolatedCwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${chosen.label} timed out after 120s.`));
    }, 120_000);

    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to launch ${chosen.label}: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (chosen.id === 'agy') {
        const parsed = parseAgyStreamOutput(stdout);
        if (parsed.text) {
          resolve(parsed.text);
          return;
        }
        const errMsg = parsed.error || stderr.trim() || stdout.trim();
        reject(new Error(`${chosen.label} returned no text (exit ${code}): ${errMsg.slice(0, 260)}`));
        return;
      }
      if (code !== 0 && !stdout.trim()) {
        reject(new Error(`${chosen.label} exited with error (${code}): ${stderr.trim().slice(0, 260)}`));
        return;
      }
      resolve(stdout.trim());
    });

    if (useStdin) {
      child.stdin.write(combinedPrompt);
    }
    child.stdin.end();
  });
}

function readBodyJson(req, limitBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
      if (raw.length > limitBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sanitizeFilename(name) {
  let base = path.basename(String(name || 'handbook.md')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
  base = base.replace(/^\.+/, '');
  if (!base || base === '.md') base = 'handbook';
  return base.endsWith('.md') ? base : `${base}.md`;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], { stdio: 'ignore', detached: true, windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch {
    // Ignore browser launch errors
  }
}

// ===== Live Trending News / Topics Fetcher (Zero Dependencies, 30-min cache) =====
const _trendingCache = new Map(); // lang -> { ts, items }
const TRENDING_TTL_MS = 30 * 60 * 1000;

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const JUNK_TITLE_RE = /Podcast:|Newsletter:|horoscope|celebrity|box office|trailer|red carpet|weather forecast|lottery|giveaway|advertorial|播客|早报|晚报|广告|抽奖|天气预报|票房|综艺/i;

const DEBATE_SIGNAL_RE = /ban|tariff|tax|strike|lawsuit|antitrust|monopoly|layoff|housing|inflation|privacy|copyright|regulation|crisis|debate|protest|subsidy|wage|debt|war|AI|polémica|huelga|impuesto|débat|grève|taxe|規制|値上げ|増税|格差|논란|규제|세금|물가|争议|监管|垄断|裁员|关税|房价|通胀|隐私|版权|补贴/i;

function scoreControversy(title) {
  let score = 0;
  if (DEBATE_SIGNAL_RE.test(title)) score += 3;
  if (/[？?]|vs\.?|versus|should|why|pourquoi|por qué|なぜ|왜|为何|为什么/i.test(title)) score += 2;
  return score;
}

function parseRssTitles(xml, source, limit = 6) {
  const out = [];
  const itemRe = /<item[\s>]([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(xml)) !== null && out.length < limit) {
    const block = m[1];
    const tm = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (!tm) continue;
    const title = decodeXmlEntities(tm[1]);
    if (!title || title.length < 7 || title.length > 90) continue;
    if (JUNK_TITLE_RE.test(title)) continue;
    out.push({ title, source });
  }
  return out;
}

async function fetchBaiduHotTopics(limit = 5) {
  const res = await fetchWithTimeout('https://top.baidu.com/api/board?platform=wise&tab=realtime', 3500);
  const json = await res.json();
  const cards = json?.data?.cards || [];
  const out = [];
  for (const card of cards) {
    const outer = Array.isArray(card?.content) ? card.content : [];
    for (const group of outer) {
      const list = Array.isArray(group?.content) ? group.content : [group];
      for (const item of list) {
        const title = String(item?.word || item?.query || '').trim();
        if (!title || title.length < 6 || title.length > 48) continue;
        if (JUNK_TITLE_RE.test(title)) continue;
        out.push({ title, source: 'Trending' });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

async function fetchWithTimeout(url, ms = 3500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'WhyPen/0.1 (Open-Source Thinking Handbook)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRssSource(url, source, limit = 5) {
  const res = await fetchWithTimeout(url, 3800);
  const xml = await res.text();
  return parseRssTitles(xml, source, limit);
}

async function fetchHackerNewsTop(limit = 5) {
  const res = await fetchWithTimeout('https://hacker-news.firebaseio.com/v0/topstories.json', 3500);
  const ids = await res.json();
  if (!Array.isArray(ids)) return [];
  const picks = ids.slice(0, limit + 3);
  const settled = await Promise.allSettled(
    picks.map(async (id) => {
      const r = await fetchWithTimeout(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, 2800);
      return await r.json();
    })
  );
  const out = [];
  for (const s of settled) {
    if (s.status !== 'fulfilled' || !s.value?.title) continue;
    const title = String(s.value.title).trim();
    if (title.length >= 10 && title.length <= 95 && !/^Ask HN:|^Show HN:/i.test(title)) {
      out.push({ title, source: 'Hacker News' });
    }
    if (out.length >= limit) break;
  }
  return out;
}

function toWhyPenQuestion(title, source, lang) {
  const clean = title.replace(/[？?！!。.]$/, '').trim();
  const shortLabel = clean.length > 28 ? `${clean.slice(0, 27)}…` : clean;
  if (lang === 'zh') {
    return {
      label: shortLabel,
      question: `争议热议「${clean}」：正反双方各自站在什么立场？背后真正的利益博弈与底层规律是什么？`,
      source,
      isLive: true,
    };
  }
  if (lang === 'ja') {
    return {
      label: shortLabel,
      question: `議論を呼ぶニュース「${clean}」：賛否それぞれの立場と、背後にある構造的な仕組みは何ですか？`,
      source,
      isLive: true,
    };
  }
  if (lang === 'ko') {
    return {
      label: shortLabel,
      question: `논쟁 이슈「${clean}」: 찬반 양측의 핵심 논리와 이면의 구조적 원리는 무엇인가요?`,
      source,
      isLive: true,
    };
  }
  if (lang === 'es') {
    return {
      label: clean.length > 42 ? `${clean.slice(0, 41)}…` : clean,
      question: `Debate actual: «${clean}» — ¿qué incentivos, conflictos de interés y principios estructurales explican las posturas enfrentadas?`,
      source,
      isLive: true,
    };
  }
  if (lang === 'fr') {
    return {
      label: clean.length > 42 ? `${clean.slice(0, 41)}…` : clean,
      question: `Débat d'actualité : « ${clean} » — quels intérêts contradictoires et mécanismes profonds expliquent cette controverse ?`,
      source,
      isLive: true,
    };
  }
  return {
    label: clean.length > 42 ? `${clean.slice(0, 41)}…` : clean,
    question: `Debate: "${clean}" — what competing incentives, trade-offs, and first principles are driving both sides of this controversy?`,
    source,
    isLive: true,
  };
}

async function getLiveTrendingTopics(lang = 'en') {
  const key = ['zh', 'en', 'ja', 'ko', 'es', 'fr'].includes(lang) ? lang : 'en';
  const cached = _trendingCache.get(key);
  if (cached && Date.now() - cached.ts < TRENDING_TTL_MS) {
    return cached.items;
  }

  // Every language pairs local/national feeds (first) with international feeds (interleaved round-robin)
  const jobsByLang = {
    zh: () => [
      fetchBaiduHotTopics(8),
      fetchRssSource('https://feeds.bbci.co.uk/zhongwen/simp/rss.xml', 'BBC中文 · 国际', 6),
      fetchRssSource('https://36kr.com/feed', '36氪 · 国内', 6),
      fetchRssSource('https://rss.dw.com/xml/rss-chi-all', 'DW中文 · 国际', 6),
    ],
    en: () => [
      fetchRssSource('https://feeds.npr.org/1001/rss.xml', 'NPR · US', 6),
      fetchRssSource('https://feeds.bbci.co.uk/news/world/rss.xml', 'BBC World', 6),
      fetchHackerNewsTop(6),
      fetchRssSource('https://feeds.bbci.co.uk/news/business/rss.xml', 'BBC Business', 6),
    ],
    ja: () => [
      fetchRssSource('https://www3.nhk.or.jp/rss/news/cat0.xml', 'NHK · 国内', 6),
      fetchRssSource('https://feeds.bbci.co.uk/japanese/rss.xml', 'BBC Japan · 国際', 6),
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/NATION?hl=ja&gl=JP&ceid=JP:ja', '国内ニュース', 6),
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/WORLD?hl=ja&gl=JP&ceid=JP:ja', '国際ニュース', 6),
    ],
    ko: () => [
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/NATION?hl=ko&gl=KR&ceid=KR:ko', '국내 이슈', 6),
      fetchRssSource('https://feeds.bbci.co.uk/korean/rss.xml', 'BBC Korea · 국제', 6),
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ko&gl=KR&ceid=KR:ko', '경제 이슈', 6),
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/WORLD?hl=ko&gl=KR&ceid=KR:ko', '세계 뉴스', 6),
    ],
    es: () => [
      fetchRssSource('https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada', 'El País · Nacional', 6),
      fetchRssSource('https://feeds.bbci.co.uk/mundo/rss.xml', 'BBC Mundo · Global', 6),
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/NATION?hl=es&gl=ES&ceid=ES:es', 'España', 6),
      fetchRssSource('https://rss.dw.com/xml/rss-sp-all', 'DW · Internacional', 6),
    ],
    fr: () => [
      fetchRssSource('https://www.lemonde.fr/rss/une.xml', 'Le Monde · France', 6),
      fetchRssSource('https://www.france24.com/fr/rss', 'France 24 · Monde', 6),
      fetchRssSource('https://news.google.com/rss/headlines/section/topic/NATION?hl=fr&gl=FR&ceid=FR:fr', 'Actu France', 6),
      fetchRssSource('https://rss.dw.com/xml/rss-fr-all', 'DW · International', 6),
    ],
  };

  const settled = await Promise.allSettled((jobsByLang[key] || jobsByLang.en)());
  const buckets = settled
    .filter((s) => s.status === 'fulfilled' && Array.isArray(s.value) && s.value.length > 0)
    .map((s) => [...s.value].sort((a, b) => scoreControversy(b.title) - scoreControversy(a.title)));

  // Round-robin interleave across sources so every batch mixes diverse perspectives
  const seen = new Set();
  const items = [];
  let idx = 0;
  while (items.length < 12) {
    let added = false;
    for (const b of buckets) {
      if (idx < b.length) {
        const entry = b[idx];
        const k = entry.title.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          items.push(toWhyPenQuestion(entry.title, entry.source, key));
          added = true;
          if (items.length >= 12) break;
        }
      }
    }
    if (!added) break;
    idx++;
  }

  if (items.length > 0) {
    _trendingCache.set(key, { ts: Date.now(), items });
  }
  return items;
}

const opts = parseArgs(process.argv.slice(2));
const SESSION_TOKEN = crypto.randomBytes(18).toString('hex');
const STATE_DIR = path.join(opts.dir, '.whypen');
const STATE_FILE = path.join(STATE_DIR, 'handbooks.json');
fs.mkdirSync(STATE_DIR, { recursive: true });

let availableClis = detectLocalClis();

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${opts.port}`);
  const pathname = urlObj.pathname;
  const origin = req.headers.origin;
  const corsHeaders = buildCorsHeaders(req, opts.allowOrigins);

  // Strict origin guard for cross-origin API calls (prevent arbitrary websites from using local CLIs)
  if (pathname.startsWith('/api/')) {
    if (origin && !isOriginAllowed(origin, opts.allowOrigins)) {
      return sendJson(res, 403, { ok: false, error: `Origin not allowed: ${origin}` });
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }
  }

  // API Routes
  if (pathname === '/api/health' && req.method === 'GET') {
    availableClis = detectLocalClis();
    return sendJson(
      res,
      200,
      {
        ok: true,
        available: true,
        app: 'whypen-bridge',
        version: APP_VERSION,
        mode: opts.tray ? 'tray' : 'cli',
        port: opts.port,
        token: SESSION_TOKEN,
        notebooksDir: opts.dir,
        clis: availableClis.map(({ id, label, command }) => ({ id, label, command })),
      },
      corsHeaders
    );
  }

  if (pathname === '/api/check-update' && req.method === 'GET') {
    let remote = null;
    if (!process.env.WHYPEN_OFFLINE_TEST) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        const r = await fetch(`https://whypen.lemmapen.com/version.json?_t=${Date.now()}`, {
          cache: 'no-store',
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (r.ok) {
          const data = await r.json();
          if (data && data.version) remote = data;
        }
      } catch {}
    }
    return sendJson(
      res,
      200,
      {
        ok: true,
        currentVersion: APP_VERSION,
        remote,
      },
      corsHeaders
    );
  }

  if (pathname === '/api/trending' && req.method === 'GET') {
    const lang = urlObj.searchParams.get('lang') || 'en';
    try {
      const items = await getLiveTrendingTopics(lang);
      return sendJson(res, 200, { ok: true, items }, corsHeaders);
    } catch {
      return sendJson(res, 200, { ok: true, items: [] }, corsHeaders);
    }
  }

  if (pathname === '/api/ollama/tags' && req.method === 'GET') {
    const rawBase = urlObj.searchParams.get('base') || 'http://127.0.0.1:11434';
    try {
      const parsed = new URL(rawBase);
      if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
        return sendJson(res, 400, { ok: false, error: 'Only local Ollama hosts are allowed' }, corsHeaders);
      }
      const resO = await fetchWithTimeout(`${parsed.origin}/api/tags`, 2500);
      const data = await resO.json();
      const models = Array.isArray(data?.models)
        ? data.models.map((m) => ({ name: String(m.name || m.model || ''), size: Number(m.size || 0) })).filter((m) => m.name)
        : [];
      return sendJson(res, 200, { ok: true, reachable: true, models }, corsHeaders);
    } catch {
      return sendJson(res, 200, { ok: true, reachable: false, models: [] }, corsHeaders);
    }
  }

  if (pathname.startsWith('/api/')) {
    const token = req.headers['x-whypen-token'];
    if (token !== SESSION_TOKEN) {
      return sendJson(res, 403, { ok: false, error: 'Invalid session token' }, corsHeaders);
    }
  }

  if (pathname === '/api/shutdown' && req.method === 'POST') {
    sendJson(res, 200, { ok: true }, corsHeaders);
    setTimeout(() => process.exit(0), 120);
    return;
  }

  if (pathname === '/api/handbooks' && req.method === 'GET') {
    if (fs.existsSync(STATE_FILE)) {
      try {
        const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        return sendJson(res, 200, { ok: true, handbooks: Array.isArray(data) ? data : [] }, corsHeaders);
      } catch {
        return sendJson(res, 200, { ok: true, handbooks: [] }, corsHeaders);
      }
    }
    return sendJson(res, 200, { ok: true, handbooks: [] }, corsHeaders);
  }

  if (pathname === '/api/handbooks' && req.method === 'POST') {
    try {
      const body = await readBodyJson(req);
      const handbooks = Array.isArray(body.handbooks) ? body.handbooks : [];
      const markdownFiles = Array.isArray(body.markdownFiles) ? body.markdownFiles : [];
      fs.mkdirSync(STATE_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(handbooks, null, 2), 'utf8');
      for (const file of markdownFiles) {
        const safeName = sanitizeFilename(file.filename);
        fs.writeFileSync(path.join(opts.dir, safeName), String(file.content || ''), 'utf8');
      }
      return sendJson(res, 200, { ok: true, saved: markdownFiles.length }, corsHeaders);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message }, corsHeaders);
    }
  }

  if (pathname === '/api/complete' && req.method === 'POST') {
    try {
      const body = await readBodyJson(req);
      const text = await runCliCompletion({
        cliId: body.cli,
        model: body.model,
        effort: body.effort || 'medium',
        systemPrompt: String(body.systemPrompt || ''),
        userPrompt: String(body.userPrompt || ''),
        availableClis,
      });
      return sendJson(res, 200, { ok: true, text }, corsHeaders);
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message }, corsHeaders);
    }
  }

  // Static files from `web/`
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.resolve(WEB_DIR, rel);
  const insideWeb = fullPath === WEB_DIR || fullPath.startsWith(WEB_DIR + path.sep);
  if (!insideWeb || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const resHeaders = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
  if (rel === 'version.json') {
    resHeaders['Cache-Control'] = 'no-store, max-age=0';
    resHeaders['Access-Control-Allow-Origin'] = '*';
  }
  res.writeHead(200, resHeaders);
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(opts.port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${opts.port}`;
  console.log('');
  console.log('  WhyPen — Local-First Thinking Handbook (by LemmaPen)');
  console.log(`  Web UI:      ${url}`);
  console.log(`  Notebooks:   ${opts.dir}`);
  console.log(
    `  Local CLIs:  ${availableClis.length ? availableClis.map((c) => c.command).join(', ') : 'none detected (use API Key / Ollama / Demo in Settings)'}`
  );
  console.log('');
  if (opts.open) openBrowser(url);
});
