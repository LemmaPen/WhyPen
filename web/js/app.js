// WhyPen Main Application Controller (Multi-Language + Browser Language Detection)

import { getSampleQuestions } from './demo-data.js';
import { iconSvg, handbookIconSvg } from './icons.js';
import {
  SUPPORTED_LANGS,
  getCurrentLang,
  setCurrentLang,
  getLangMeta,
  getSuggestedLang,
  dismissLanguageSuggestion,
  t,
} from './i18n.js';
import {
  loadHandbooks,
  persistHandbooks,
  resetDemoHandbooks,
  isUntouchedDemoHandbooks,
  loadSettings,
  saveSettings,
  loadProfile,
  saveProfile,
  loadRecentQuestions,
  saveRecentQuestions,
  loadTopicsHidden,
  saveTopicsHidden,
  loadUsageStats,
  recordUsageEvent,
  loadTheme,
  saveTheme,
  detectLocalBridge,
  getBridgeLastProbeStatus,
  canBindLocalFolder,
  getBoundFolderName,
  bindLocalFolder,
  splitSectionPath,
  slugify,
  todayStr,
} from './storage.js';
import { exploreQuestion, followUpOnPrinciple, runHandbookGapCheck, organizeHandbook } from './ai-engine.js';
import { startOpenRouterOAuth, handleOpenRouterOAuthCallback, maskApiKey } from './openrouter-oauth.js';
import {
  exportHandbookMarkdown,
  exportHandbookInteractiveHtml,
  exportHandbookPdf,
  renderThinkingCardToCanvas,
  downloadCanvasPng,
} from './exporters.js';

const SIDEBAR_HB_LIMIT = 5;
const APP_VERSION = '0.2.0';
const RELEASES_URL = 'https://github.com/LemmaPen/WhyPen/releases';

function loadBoolPref(key, fallback = false) {
  try {
    const v = localStorage.getItem(key);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {}
  return fallback;
}

function saveBoolPref(key, val) {
  try { localStorage.setItem(key, val ? '1' : '0'); } catch {}
}

const state = {
  lang: getCurrentLang(),
  suggestedLang: null,
  view: 'explore', // 'explore' | 'handbook' | 'library'
  handbooks: [],
  activeHandbookId: null,
  libraryQuery: '',
  libraryFilter: 'all', // 'all' | 'pinned'
  librarySort: 'recent', // 'recent' | 'units' | 'name'
  collapsedSidebarSecs: {
    hb: loadBoolPref('whypen_sec_hb_collapsed_v1', false),
    recent: loadBoolPref('whypen_sec_recent_collapsed_v1', false),
  },
  settings: loadSettings(),
  profile: loadProfile(),
  recentQuestions: loadRecentQuestions(),
  recentFilter: 'active', // 'active' | 'archived'
  update: {
    status: 'idle', // 'idle' | 'checking' | 'uptodate' | 'available' | 'error'
    latestVersion: '',
    notes: '',
    downloadUrl: RELEASES_URL,
    canReloadInPlace: true,
    dismissed: false,
    lastCheckedAt: 0,
  },
  activeRecentId: null,
  topicsHidden: loadTopicsHidden(),
  bridgeInfo: null,

  // Active exploration state
  exploring: false,
  exploration: null,
  openedLensIds: new Set(),
  skippedLensIds: new Set(),
  calibratedDone: new Set(),
  savedLenses: {}, // { [lensId]: { handbookId, handbookTitle, unitId } }
  collapsedDrawers: new Set(), // principle drawers are OPEN by default; user can collapse any
  drawerOpenFor: null, // used in Handbook view (opt-in per unit)
  drawerModeByKey: {}, // { [key]: 'free' | 'feynman' }
  threadsByKey: {},
  drawerBusyKey: null,

  // Handbook gap check, multi-level tree, paged reader, inline editing & AI organize state
  hbViewMode: 'page', // 'page' | 'grid' | 'all'
  activeUnitIdByHb: {}, // { [hbId]: unitId }
  collapsedTreePaths: new Set(),
  gapCheckByHb: {},
  editingThoughtUnitId: null,
  editingUnitId: null,
  editingHbMetaId: null,
  pendingOrganize: null, // { handbookId, proposal }
  undoOrganizeByHb: {}, // { [hbId]: unitsSnapshot }
  exportStudio: null, // { title, description, items: [{ key, checked, handbookId, handbookTitle, unit }] }

  pendingSave: null,
  shareCardFilename: 'whypen-card.png',
  liveTrendingByLang: {}, // { [lang]: [{ label, question, source, isLive }] }
  topicOffset: 0,
  ollamaState: { checked: false, reachable: false, models: [] },
  creditsFreePool: null,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMd(text) {
  return escapeHtml(text || '')
    .split(/\n{2,}/)
    .map((p) => {
      const html = p
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br />');
      return `<p>${html}</p>`;
    })
    .join('');
}

let _toastTimer = 0;
function showToast(msg, ms = 2600, action = null) {
  const el = $('toast');
  if (!el) return;
  el.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  if (action && action.label && typeof action.onClick === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      el.classList.remove('show');
      action.onClick();
    });
    el.appendChild(btn);
  }
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function effortLabelText(code) {
  if (code === 'low') return t('effortLow');
  if (code === 'high') return t('effortHigh');
  if (code === 'medium') return t('effortMedium');
  return t('effortAuto');
}

function formatFriendlyOllamaName(rawName, lang = state.lang) {
  const name = String(rawName || '').trim();
  if (!name) return t('localModelFallback', {}, lang);
  const low = name.toLowerCase();
  const families = [
    ['deepseek', 'DeepSeek'],
    ['qwen', 'Qwen'],
    ['llama', 'Llama'],
    ['gemma', 'Gemma'],
    ['glm', 'GLM'],
    ['mistral', 'Mistral'],
    ['mixtral', 'Mistral'],
  ];
  for (const [needle, family] of families) {
    if (low.includes(needle)) return t('localModelNamed', { family, name }, lang);
  }
  return t('localModelGeneric', { name }, lang);
}

async function detectOllamaModels(baseUrlOverride = '') {
  const base = (baseUrlOverride || $('ollamaBaseUrl')?.value || state.settings.ollamaBaseUrl || 'http://127.0.0.1:11434')
    .trim()
    .replace(/\/+$/, '');
  let reachable = false;
  let models = [];

  // 1. Prefer local bridge proxy when available (avoids browser CORS issues with Ollama)
  if (state.bridgeInfo?.available) {
    try {
      const bBase = state.bridgeInfo.baseUrl || '';
      const res = await fetch(`${bBase}/api/ollama/tags?base=${encodeURIComponent(base)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        reachable = Boolean(data?.reachable);
        models = Array.isArray(data?.models) ? data.models : [];
      }
    } catch {}
  }

  // 2. Direct browser fetch fallback (pure web mode)
  if (!reachable) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2200);
    try {
      const res = await fetch(`${base}/api/tags`, { signal: ctrl.signal, cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        reachable = true;
        models = Array.isArray(data?.models)
          ? data.models.map((m) => ({ name: String(m.name || m.model || ''), size: Number(m.size || 0) })).filter((m) => m.name)
          : [];
      }
    } catch {
      // Ollama not running or CORS blocked
    } finally {
      clearTimeout(timer);
    }
  }

  state.ollamaState = { checked: true, reachable, models };
  renderOllamaSettingsState();
  return state.ollamaState;
}

function renderOllamaSettingsState() {
  const box = $('ollamaStatusBox');
  const sel = $('ollamaModelSelect');
  const inp = $('ollamaModel');
  if (!box || !sel) return;

  const { reachable, models } = state.ollamaState;
  sel.innerHTML = '';

  if (reachable && models.length > 0) {
    box.textContent = t('ollamaDetectedMsg', { n: models.length });
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.name;
      const gb = m.size > 0 ? ` · ${(m.size / (1024 ** 3)).toFixed(1)} GB` : '';
      opt.textContent = `${formatFriendlyOllamaName(m.name)}${gb}`;
      sel.appendChild(opt);
    }
    const curVal = inp?.value.trim() || state.settings.ollamaModel || '';
    if (models.some((m) => m.name === curVal)) {
      sel.value = curVal;
    } else {
      sel.value = models[0].name;
      if (inp && !curVal) inp.value = models[0].name;
    }
  } else {
    box.textContent = reachable ? t('ollamaEmptyMsg') : t('ollamaOfflineMsg');
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = t('ollamaNoneOpt');
    sel.appendChild(opt);
  }
}

function syncEffortControls() {
  const cur = state.settings.effort || 'auto';
  const askSel = $('askEffortSelect');
  if (askSel) {
    askSel.title = t('effortHintAuto');
    const labels = {
      auto: t('effortAuto'),
      low: t('effortLow'),
      medium: t('effortMedium'),
      high: t('effortHigh'),
    };
    for (const opt of askSel.options) {
      if (labels[opt.value]) opt.textContent = labels[opt.value];
    }
    askSel.value = cur;
  }
  const setSel = $('settingsEffortSelect');
  if (setSel) setSel.value = cur;
}

function applyTheme(theme) {
  const tMode = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', tMode);
  saveTheme(tMode);
}

function closeMobileSidebar() {
  $('sidebar')?.classList.remove('open');
  $('sidebarBackdrop')?.classList.remove('open');
}

function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
}

function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
}

function getActiveHandbook() {
  return state.handbooks.find((h) => h.id === state.activeHandbookId) || null;
}

// ===== i18n Static Sync & Language Switcher =====
function applyStaticTranslations() {
  const meta = getLangMeta(state.lang);
  document.documentElement.lang = meta.htmlLang;
  document.title = t('pageTitle');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });

  const heroTitle = $('heroTitle');
  if (heroTitle) heroTitle.innerHTML = t('heroTitleHtml');
  const askInput = $('askInput');
  if (askInput) askInput.placeholder = t('askPlaceholder');
  const bridgeModelInput = $('bridgeModelInput');
  if (bridgeModelInput) bridgeModelInput.placeholder = t('bridgeModelPh');
  const profSum = $('profileSummary');
  if (profSum) profSum.placeholder = t('profileSummaryPh');
  const saveNewHb = $('saveUnitNewHandbook');
  if (saveNewHb) saveNewHb.placeholder = t('saveNewHbPh');
  const saveThought = $('saveUnitThought');
  if (saveThought) saveThought.placeholder = t('saveThoughtPh');

  const shortLbl = $('langCurrentShort');
  if (shortLbl) shortLbl.textContent = meta.short;
  syncEffortControls();
  renderUpdateUi();
}

function renderLangDropdown() {
  const menu = $('langDropdownMenu');
  if (!menu) return;
  menu.innerHTML = '';
  for (const item of SUPPORTED_LANGS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lang-menu-item' + (state.lang === item.code ? ' active' : '');
    btn.innerHTML = `<span>${escapeHtml(item.label)}</span>${state.lang === item.code ? '<span>✓</span>' : ''}`;
    btn.addEventListener('click', () => {
      menu.classList.remove('open');
      switchLanguage(item.code, true);
    });
    menu.appendChild(btn);
  }
}

function renderLangSuggestBanner() {
  const banner = $('langSuggestBanner');
  if (!banner) return;
  const sug = state.suggestedLang;
  if (!sug || sug === state.lang) {
    banner.style.display = 'none';
    return;
  }
  // Display the suggestion banner strictly in the user's detected browser language!
  $('langSuggestText').textContent = t('suggestBanner', {}, sug);
  $('btnLangSuggestAccept').textContent = t('suggestSwitch', {}, sug);
  $('btnLangSuggestKeep').textContent = t('suggestKeep', {}, sug);
  banner.style.display = '';
}

async function switchLanguage(nextCode, announce = true) {
  const valid = setCurrentLang(nextCode);
  state.lang = valid;
  state.suggestedLang = null;

  // If the user still only has untouched demo handbooks, refresh demo handbooks to the new language
  if (isUntouchedDemoHandbooks(state.handbooks)) {
    state.handbooks = await resetDemoHandbooks(valid);
    if (!state.handbooks.some((h) => h.id === state.activeHandbookId)) {
      state.activeHandbookId = state.handbooks[0]?.id || null;
    }
  }

  // Clear stale demo gap checks so they regenerate cleanly in the new language
  state.gapCheckByHb = {};

  applyStaticTranslations();
  renderLangDropdown();
  renderLangSuggestBanner();
  state.topicOffset = 0;
  renderSamplePills();
  refreshLiveTrendingTopics(valid);
  renderAll();

  if (announce) {
    showToast(t('toastLangSwitched', { label: getLangMeta(valid).label }));
  }
}

function getSidebarOrderedHandbooks() {
  const pinned = state.handbooks.filter((h) => h.pinned);
  const rest = state.handbooks.filter((h) => !h.pinned);
  const ordered = [...pinned, ...rest];
  if (ordered.length <= SIDEBAR_HB_LIMIT) return ordered;
  const shown = ordered.slice(0, SIDEBAR_HB_LIMIT);
  if (state.view === 'handbook' && state.activeHandbookId && !shown.some((h) => h.id === state.activeHandbookId)) {
    const active = ordered.find((h) => h.id === state.activeHandbookId);
    if (active) shown.push(active);
  }
  return shown;
}

// ===== Sidebar & Status Rendering =====
function renderSidebar() {
  const navBtn = $('btnNavExplore');
  if (navBtn) navBtn.classList.toggle('active', state.view === 'explore');

  const hbSec = $('sidebarHandbooksSection');
  const hbToggleBtn = $('btnToggleHbSection');
  if (hbSec) hbSec.classList.toggle('is-collapsed', Boolean(state.collapsedSidebarSecs.hb));
  if (hbToggleBtn) hbToggleBtn.setAttribute('aria-expanded', state.collapsedSidebarSecs.hb ? 'false' : 'true');

  const libHeadBtn = $('btnOpenLibraryHead');
  if (libHeadBtn) {
    libHeadBtn.classList.toggle('active', state.view === 'library');
  }

  const list = $('handbookList');
  if (list) {
    list.innerHTML = '';
    const visibleHandbooks = getSidebarOrderedHandbooks();
    for (const hb of visibleHandbooks) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'handbook-nav-item' + (state.view === 'handbook' && state.activeHandbookId === hb.id ? ' active' : '');
      btn.title = hb.title;
      btn.innerHTML = `
        <span class="hb-emoji">${handbookIconSvg(hb, 15)}</span>
        <span class="hb-title">${escapeHtml(hb.title)}</span>
        ${hb.pinned ? `<span class="hb-pin-dot" title="${escapeHtml(t('libraryUnpinTip'))}">${iconSvg('pin', 11)}</span>` : ''}
        <span class="hb-count">${(hb.units || []).length}</span>
      `;
      btn.addEventListener('click', () => {
        state.view = 'handbook';
        state.activeHandbookId = hb.id;
        state.drawerOpenFor = null;
        closeMobileSidebar();
        renderAll();
      });
      list.appendChild(btn);
    }

    if (state.handbooks.length > SIDEBAR_HB_LIMIT) {
      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'sidebar-all-hb-btn' + (state.view === 'library' ? ' active' : '');
      allBtn.id = 'btnSidebarAllHandbooks';
      allBtn.innerHTML = `
        <span>${escapeHtml(t('allHandbooksLink', { n: state.handbooks.length }))}</span>
        ${iconSvg('chevronRight', 13)}
      `;
      allBtn.addEventListener('click', () => {
        state.view = 'library';
        closeMobileSidebar();
        renderAll();
      });
      list.appendChild(allBtn);
    }
  }

  const recentSec = $('recentQuestionsSection');
  const recentToggleBtn = $('btnToggleRecentSection');
  if (recentSec) recentSec.classList.toggle('is-collapsed', Boolean(state.collapsedSidebarSecs.recent));
  if (recentToggleBtn) recentToggleBtn.setAttribute('aria-expanded', state.collapsedSidebarSecs.recent ? 'false' : 'true');
  const recentList = $('recentQuestionsList');
  const archiveToggle = $('btnToggleRecentArchive');
  if (recentSec && recentList) {
    const activeChats = state.recentQuestions.filter((c) => !c.archived);
    const archivedChats = state.recentQuestions.filter((c) => c.archived);

    if (state.recentQuestions.length > 0) {
      recentSec.style.display = '';
      if (state.recentFilter === 'archived' && archivedChats.length === 0) {
        state.recentFilter = 'active';
      }

      if (archiveToggle) {
        if (state.recentFilter === 'archived') {
          archiveToggle.style.display = '';
          archiveToggle.textContent = t('recentActiveTab');
        } else if (archivedChats.length > 0) {
          archiveToggle.style.display = '';
          archiveToggle.textContent = t('recentArchiveTab', { n: archivedChats.length });
        } else {
          archiveToggle.style.display = 'none';
        }
      }

      const shown = state.recentFilter === 'archived' ? archivedChats : activeChats;
      recentList.innerHTML = '';
      if (!shown.length) {
        const empty = document.createElement('div');
        empty.className = 'recent-empty-hint';
        empty.textContent = state.recentFilter === 'archived' ? t('recentNoArchived') : t('recentNoActive');
        recentList.appendChild(empty);
      } else {
        for (const entry of shown.slice(0, 12)) {
          const row = document.createElement('div');
          row.className = 'recent-row' + (state.view === 'explore' && state.activeRecentId === entry.id ? ' active' : '');

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'recent-item';
          btn.textContent = entry.question;
          btn.title = entry.question;
          btn.addEventListener('click', () => {
            state.view = 'explore';
            state.activeRecentId = entry.id;
            closeMobileSidebar();
            $('askInput').value = entry.question;
            if (entry.exploration && entry.exploration.directAnswer) {
              state.exploring = false;
              state.exploration = structuredClone(entry.exploration);
              state.openedLensIds.clear();
              state.skippedLensIds.clear();
              state.collapsedDrawers.clear();
              state.savedLenses = {};
              state.drawerOpenFor = null;
              renderAll();
            } else {
              runExplore(entry.question);
            }
          });

          const acts = document.createElement('div');
          acts.className = 'recent-row-actions';

          const archBtn = document.createElement('button');
          archBtn.type = 'button';
          archBtn.className = 'recent-act-btn';
          archBtn.dataset.chatAct = entry.archived ? 'unarchive' : 'archive';
          archBtn.title = entry.archived ? t('recentUnarchiveTip') : t('recentArchiveTip');
          archBtn.setAttribute('aria-label', archBtn.title);
          archBtn.innerHTML = entry.archived ? iconSvg('restore', 13) : iconSvg('archive', 13);
          archBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            entry.archived = !entry.archived;
            saveRecentQuestions(state.recentQuestions);
            showToast(entry.archived ? t('toastChatArchived') : t('toastChatRestored'), 2000);
            renderSidebar();
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'recent-act-btn danger';
          delBtn.dataset.chatAct = 'delete';
          delBtn.title = t('recentDeleteTip');
          delBtn.setAttribute('aria-label', delBtn.title);
          delBtn.innerHTML = iconSvg('trash', 13);
          delBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            state.recentQuestions = state.recentQuestions.filter((c) => c.id !== entry.id);
            if (state.activeRecentId === entry.id) {
              state.activeRecentId = null;
              if (state.exploration?.question === entry.question) {
                state.exploration = null;
              }
            }
            saveRecentQuestions(state.recentQuestions);
            showToast(t('toastChatDeleted'), 2000);
            renderAll();
          });

          acts.appendChild(archBtn);
          acts.appendChild(delBtn);
          row.appendChild(btn);
          row.appendChild(acts);
          recentList.appendChild(row);
        }
      }
    } else {
      recentSec.style.display = 'none';
    }
  }

  const dot = $('engineStatusDot');
  const lbl = $('engineStatusLabel');
  const prov = state.settings.provider || 'credits';
  if (dot && lbl) {
    const isLive = isActiveEngineConfigured();
    dot.classList.toggle('live', isLive);
    if (prov === 'credits') {
      if (!state.settings.creditsToken) {
        lbl.textContent = t('creditsPillOffline');
      } else {
        const bal = Number(state.settings.creditsBalance ?? 0);
        const fp = state.creditsFreePool;
        if (bal > 0) {
          lbl.textContent = t('creditsPillConnected', { balance: bal });
        } else if (fp && fp.enabled) {
          lbl.textContent = t('freePoolPillShort', { rem: fp.userRemaining, lim: fp.userLimit });
        } else {
          lbl.textContent = t('creditsPillConnected', { balance: 0 });
        }
      }
    } else if (prov === 'openrouter') {
      const shortModel = (state.settings.openrouterModel || 'openrouter/free').split('/').pop();
      lbl.textContent = state.settings.openrouterApiKey
        ? t('orPillConnected', { model: shortModel })
        : t('orPillOffline');
    } else if (prov === 'bridge') {
      const cliName = state.settings.bridgeCli && state.settings.bridgeCli !== 'auto'
        ? state.settings.bridgeCli
        : (state.bridgeInfo?.clis?.[0]?.id || 'CLI');
      lbl.textContent = state.bridgeInfo?.available
        ? t('localCliConnected', { cli: cliName })
        : t('localCliOffline');
    } else if (prov === 'openai') lbl.textContent = `API · ${state.settings.openaiModel || 'OpenAI'}`;
    else if (prov === 'gemini') lbl.textContent = `Gemini · ${state.settings.geminiModel || 'Flash'}`;
    else if (prov === 'ollama') lbl.textContent = formatFriendlyOllamaName(state.settings.ollamaModel || 'qwen2.5:7b');
  }

  const authBtn = $('btnTopbarAuth');
  if (authBtn) {
    authBtn.style.display = state.settings.creditsToken ? 'none' : '';
  }

  const sLbl = $('storageBadgeLabel');
  if (sLbl) {
    const bound = getBoundFolderName();
    sLbl.textContent = bound
      ? t('folderLabel', { name: bound.split(/[\\/]/).pop() })
      : t('localStorageLabel');
  }
}

function renderTopbar() {
  const bc = $('topbarBreadcrumb');
  const actions = $('topbarActions');
  const sep = $('topbarSep');
  if (!bc || !actions) return;
  actions.innerHTML = '';

  const syncSep = () => {
    if (sep) sep.style.display = actions.childElementCount > 0 ? '' : 'none';
  };

  if (state.view === 'explore') {
    bc.textContent = state.exploration
      ? t('breadcrumbExploring', { q: state.exploration.question.slice(0, 28) })
      : t('breadcrumbExplore');
    if (state.exploration) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'topbar-btn';
      clearBtn.textContent = t('backToBlank');
      clearBtn.addEventListener('click', () => {
        state.exploration = null;
        state.openedLensIds.clear();
        state.skippedLensIds.clear();
        $('askInput').value = '';
        renderAll();
      });
      actions.appendChild(clearBtn);
    }
    syncSep();
    return;
  }

  if (state.view === 'library') {
    bc.textContent = t('libraryTitle');
    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'topbar-btn accent';
    newBtn.innerHTML = `${iconSvg('plus', 13)}<span>${escapeHtml(t('newHandbook').replace(/^\+\s*/, ''))}</span>`;
    newBtn.addEventListener('click', () => $('btnCreateHandbook')?.click());
    actions.appendChild(newBtn);
    syncSep();
    return;
  }

  const hb = getActiveHandbook();
  if (!hb) {
    syncSep();
    return;
  }
  bc.textContent = hb.title;

  const orgBtn = document.createElement('button');
  orgBtn.type = 'button';
  orgBtn.className = 'topbar-btn';
  orgBtn.innerHTML = `${iconSvg('layers', 13)}<span>${escapeHtml(t('organizeBtn'))}</span>`;
  orgBtn.title = t('organizeTitle');
  orgBtn.addEventListener('click', () => triggerOrganizeHandbook(hb));
  actions.appendChild(orgBtn);

  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.className = 'topbar-btn accent';
  exportBtn.id = 'btnOpenExportStudio';
  exportBtn.innerHTML = `${iconSvg('download', 13)}<span>${escapeHtml(t('exportStudioBtn'))}</span>`;
  exportBtn.addEventListener('click', () => openExportStudioModal(hb));
  actions.appendChild(exportBtn);
  syncSep();
}

// ===== VIEW 1: Explore Stage =====
async function refreshLiveTrendingTopics(lang = state.lang) {
  const key = ['zh', 'en', 'ja', 'ko', 'es', 'fr'].includes(lang) ? lang : 'en';
  if (Array.isArray(state.liveTrendingByLang[key]) && state.liveTrendingByLang[key].length > 0) {
    renderSamplePills();
    return;
  }
  const base = state.bridgeInfo?.baseUrl || '';
  if (location.protocol === 'file:' && !base) return;
  try {
    const res = await fetch(`${base}/api/trending?lang=${encodeURIComponent(key)}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.ok && Array.isArray(data.items) && data.items.length > 0) {
      state.liveTrendingByLang[key] = data.items;
      renderSamplePills();
    }
  } catch {
    // Pure static offline deployment: seamlessly keep curated trending topic pool
  }
}

function getCombinedTopicPool() {
  const key = ['zh', 'en', 'ja', 'ko', 'es', 'fr'].includes(state.lang) ? state.lang : 'en';
  const live = state.liveTrendingByLang[key] || [];
  const curated = getSampleQuestions(state.lang) || [];
  if (!live.length) return curated;

  // Interleave 2 curated high-controversy debates + 1 live trending debate per batch of 3
  const mixed = [];
  let li = 0;
  let ci = 0;
  while (li < live.length || ci < curated.length) {
    if (ci < curated.length) mixed.push(curated[ci++]);
    if (li < live.length) mixed.push(live[li++]);
    if (ci < curated.length) mixed.push(curated[ci++]);
  }
  return mixed;
}

function renderSamplePills() {
  const panel = $('topicsPanel');
  const wrap = $('askSamplePills');
  const titleEl = $('topicsPanelTitle');
  const shufBtn = $('btnTopicsShuffle');
  const togBtn = $('btnTopicsToggle');
  if (!wrap || !panel) return;

  panel.classList.toggle('collapsed', Boolean(state.topicsHidden));
  if (titleEl) titleEl.textContent = t('topicsPanelTitle');
  if (shufBtn) {
    shufBtn.innerHTML = `${iconSvg('refresh', 12)}<span>${escapeHtml(t('refreshTopics'))}</span>`;
    shufBtn.style.display = state.topicsHidden ? 'none' : '';
  }
  if (togBtn) {
    togBtn.innerHTML = state.topicsHidden
      ? `${iconSvg('chevronDown', 13)}<span>${escapeHtml(t('topicsShow').replace(/\s*▾\s*$/, ''))}</span>`
      : `${iconSvg('chevronUp', 13)}<span>${escapeHtml(t('topicsHide'))}</span>`;
  }

  if (state.topicsHidden) {
    wrap.innerHTML = '';
    return;
  }

  const pool = getCombinedTopicPool();
  const pageSize = 3;
  const total = pool.length;
  const start = total > 0 ? (state.topicOffset % total) : 0;
  const picks = [];
  for (let i = 0; i < Math.min(pageSize, total); i++) {
    picks.push(pool[(start + i) % total]);
  }
  if (shufBtn) {
    shufBtn.style.display = total > pageSize ? '' : 'none';
  }

  wrap.innerHTML = '';
  for (const item of picks) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sample-pill';
    btn.title = item.question;
    const badge = item.isLive
      ? (item.source ? `${t('trendingTag')} · ${item.source}` : t('trendingTag'))
      : t('curatedTag');
    const tagCls = item.isLive ? 'sample-pill-tag' : 'sample-pill-tag curated';
    btn.innerHTML = `<span class="${tagCls}">${escapeHtml(badge)}</span><span class="sample-pill-text">${escapeHtml(item.label)}</span>`;
    btn.addEventListener('click', () => {
      $('askInput').value = item.question;
      runExplore(item.question);
    });
    wrap.appendChild(btn);
  }
}

function renderExploreStage() {
  const hero = $('exploreHero');
  const stage = $('exploreStage');
  if (!stage) return;

  const hasActiveExplore = Boolean(state.exploration || state.exploring);
  hero?.classList.toggle('compact', hasActiveExplore);
  $('topicsPanel')?.classList.toggle('explore-active-hidden', hasActiveExplore);
  stage.innerHTML = '';

  if (state.exploring) {
    stage.innerHTML = `<div class="loading-card"><span class="spinner"></span><span>${escapeHtml(t('loadingExplore'))}</span></div>`;
    return;
  }

  if (!state.exploration) {
    stage.innerHTML = `
      <div class="empty-explore-cards">
        <div class="philosophy-card">
          <span class="step-num">${escapeHtml(t('phil1Step'))}</span>
          <h3>${escapeHtml(t('phil1Title'))}</h3>
          <p>${escapeHtml(t('phil1Desc'))}</p>
        </div>
        <div class="philosophy-card">
          <span class="step-num">${escapeHtml(t('phil2Step'))}</span>
          <h3>${escapeHtml(t('phil2Title'))}</h3>
          <p>${escapeHtml(t('phil2Desc'))}</p>
        </div>
        <div class="philosophy-card">
          <span class="step-num">${escapeHtml(t('phil3Step'))}</span>
          <h3>${escapeHtml(t('phil3Title'))}</h3>
          <p>${escapeHtml(t('phil3Desc'))}</p>
        </div>
      </div>
    `;
    return;
  }

  const exp = state.exploration;

  if (exp.relatedHandbookId && exp.relatedUnitId) {
    const relHb = state.handbooks.find((h) => h.id === exp.relatedHandbookId);
    const relUnit = relHb?.units?.find((u) => u.id === exp.relatedUnitId);
    if (relHb && relUnit) {
      const banner = document.createElement('div');
      banner.className = 'recall-banner';
      banner.innerHTML = `
        <div class="recall-banner-body">
          <strong>${iconSvg('link', 13)} ${escapeHtml(t('recallHeader', { hb: relHb.title }))}</strong>
          <p>${escapeHtml(exp.relatedReason || t('recallFallback', { title: relUnit.title }))}</p>
        </div>
        <button type="button" class="recall-jump-btn">${escapeHtml(t('recallJump'))}</button>
      `;
      banner.querySelector('.recall-jump-btn').addEventListener('click', () => {
        state.view = 'handbook';
        state.activeHandbookId = relHb.id;
        renderAll();
        setTimeout(() => {
          document.getElementById(`hb-unit-${relUnit.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      });
      stage.appendChild(banner);
    }
  }

  const ansCard = document.createElement('div');
  ansCard.className = 'direct-answer-card';
  const effMeta = exp.effortMeta;
  const effBadgeHtml = effMeta
    ? `<span class="effort-badge" title="${escapeHtml(t('effortHintAuto'))}">${escapeHtml(
        effMeta.isAuto
          ? t('effortAutoResolved', { level: effortLabelText(effMeta.resolved) })
          : t('effortBadge', { mode: effortLabelText(effMeta.resolved) })
      )}</span>`
    : '';
  ansCard.innerHTML = `
    <div class="direct-meta-row">
      <div class="layer-tag" style="margin:0;">${escapeHtml(t('directTag'))}</div>
      ${effBadgeHtml}
    </div>
    <h2 class="question-echo">${escapeHtml(exp.question)}</h2>
    <div class="direct-answer-text">${renderInlineMd(exp.directAnswer)}</div>
  `;
  stage.appendChild(ansCard);

  if (exp.lenses && exp.lenses.length) {
    const picker = document.createElement('div');
    picker.className = 'lens-picker-section';
    picker.innerHTML = `
      <div class="lens-picker-head">
        <h2>${escapeHtml(t('lensHead'))}</h2>
        <span>${escapeHtml(t('lensSub'))}</span>
      </div>
      <div class="lens-grid" id="lensGrid"></div>
    `;
    const grid = picker.querySelector('#lensGrid');
    for (const lens of exp.lenses) {
      const isOpen = state.openedLensIds.has(lens.id);
      const isSkipped = state.skippedLensIds.has(lens.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'lens-card-btn' + (isOpen ? ' opened' : '') + (isSkipped ? ' skipped' : '');
      card.innerHTML = `
        <span class="lens-domain">${escapeHtml(lens.domain)}</span>
        <strong>${escapeHtml(lens.title)}</strong>
        <p>${escapeHtml(lens.teaser)}</p>
        <div class="lens-card-state">
          <span>${escapeHtml(isOpen ? t('lensOpened') : isSkipped ? t('lensSkipped') : t('lensClickToOpen'))}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        if (state.openedLensIds.has(lens.id)) {
          document.getElementById(`principle-${lens.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          state.skippedLensIds.delete(lens.id);
          state.openedLensIds.add(lens.id);
          renderExploreStage();
          setTimeout(() => {
            document.getElementById(`principle-${lens.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 50);
        }
      });
      grid.appendChild(card);
    }
    stage.appendChild(picker);

    for (const lens of exp.lenses) {
      if (!state.openedLensIds.has(lens.id)) continue;
      stage.appendChild(buildPrincipleBlockEl(lens, exp));
    }
  }
}

function buildPrincipleBlockEl(lens, exp) {
  const block = document.createElement('article');
  block.className = 'principle-block';
  block.id = `principle-${lens.id}`;
  const isDone = state.calibratedDone.has(lens.id);
  const savedInfo = state.savedLenses[lens.id] || null;

  const rightActionHtml = savedInfo
    ? `<div class="saved-lens-pill">
         <span>${escapeHtml(t('savedInHandbookBadge', { title: savedInfo.handbookTitle }))}</span>
         <button type="button" class="saved-lens-jump" data-act="jump-saved">${escapeHtml(t('viewHandbookNow'))}</button>
       </div>`
    : `<button type="button" class="btn-primary" data-act="save-unit">${escapeHtml(t('saveToHandbook'))}</button>`;

  const isDrawerOpen = !state.collapsedDrawers.has(lens.id);
  block.innerHTML = `
    <div class="principle-head">
      <div class="principle-title-wrap">
        <span class="principle-badge">✦ ${escapeHtml(lens.domain)}</span>
        <h3 class="principle-title">${escapeHtml(lens.title)}</h3>
      </div>
      <div class="calibrate-pills">
        <button type="button" class="mini-pill${isDone ? ' done' : ''}" data-act="fluent">${escapeHtml(isDone ? t('fluentDone') : t('fluentBtn'))}</button>
        <button type="button" class="mini-pill" data-act="simpler">${escapeHtml(t('simplerBtn'))}</button>
      </div>
    </div>
    <div class="principle-body">${renderInlineMd(lens.body)}</div>
    ${lens.takeaway ? `<div class="principle-takeaway"><strong>${escapeHtml(t('takeawayLabel'))}</strong>${escapeHtml(lens.takeaway)}</div>` : ''}
    <div class="principle-actions">
      <div class="principle-actions-left">
        <button type="button" class="btn-secondary" data-act="toggle-drawer">
          ${escapeHtml(isDrawerOpen ? t('toggleDrawerClose') : t('toggleDrawerOpen'))}
        </button>
      </div>
      <div class="principle-actions-right">
        ${rightActionHtml}
      </div>
    </div>
  `;

  block.querySelector('[data-act="fluent"]').addEventListener('click', () => {
    state.calibratedDone.add(lens.id);
    if (lens.domain && !state.profile.fluent.includes(lens.domain)) {
      state.profile.fluent.push(lens.domain);
      saveProfile(state.profile);
    }
    showToast(t('toastFluent', { domain: lens.domain }));
    renderExploreStage();
  });

  block.querySelector('[data-act="simpler"]').addEventListener('click', () => {
    if (lens.domain && !state.profile.unfamiliar.includes(lens.domain)) {
      state.profile.unfamiliar.push(lens.domain);
      saveProfile(state.profile);
    }
    state.collapsedDrawers.delete(lens.id);
    renderExploreStage();
    runFollowUp(lens.id, {
      mode: 'simpler',
      userInput: t('tagSimpler'),
      question: exp.question,
      principle: lens,
    });
  });

  block.querySelector('[data-act="toggle-drawer"]').addEventListener('click', () => {
    if (state.collapsedDrawers.has(lens.id)) state.collapsedDrawers.delete(lens.id);
    else state.collapsedDrawers.add(lens.id);
    state.drawerModeByKey[lens.id] = 'free';
    renderExploreStage();
  });

  block.querySelector('[data-act="jump-saved"]')?.addEventListener('click', () => {
    if (!savedInfo) return;
    openHandbookUnit(savedInfo.handbookId, savedInfo.unitId);
  });

  block.querySelector('[data-act="save-unit"]')?.addEventListener('click', () => {
    openSaveUnitModal({
      lensId: lens.id,
      originQuestion: exp.question,
      domain: lens.domain,
      section: exp.suggestedSection || '',
      title: lens.title,
      body: lens.body + (lens.takeaway ? `\n\n**${t('takeawayLabel')}**${lens.takeaway}` : ''),
      thought: '',
      suggestedHandbookId: exp.suggestedHandbookId,
      suggestedHandbookTitle: exp.suggestedHandbookTitle,
      relatedHandbookId: exp.relatedHandbookId,
      relatedUnitId: exp.relatedUnitId,
    });
  });

  if (isDrawerOpen) {
    block.appendChild(
      buildInlineDrawerEl(lens.id, {
        question: exp.question,
        principle: lens,
        suggestedFollowUps: lens.followUps || [],
        onSaveThought: (thoughtText) => {
          openSaveUnitModal({
            lensId: lens.id,
            originQuestion: exp.question,
            domain: lens.domain,
            section: exp.suggestedSection || '',
            title: lens.title,
            body: lens.body + (lens.takeaway ? `\n\n**${t('takeawayLabel')}**${lens.takeaway}` : ''),
            thought: thoughtText,
            suggestedHandbookId: exp.suggestedHandbookId,
            suggestedHandbookTitle: exp.suggestedHandbookTitle,
            relatedHandbookId: exp.relatedHandbookId,
            relatedUnitId: exp.relatedUnitId,
          });
        },
      })
    );
  }

  return block;
}

function buildInlineDrawerEl(key, { question, principle, suggestedFollowUps = [], onSaveThought }) {
  const drawer = document.createElement('div');
  drawer.className = 'inline-drawer';
  const thread = state.threadsByKey[key] || [];
  const isBusy = state.drawerBusyKey === key;
  const isFeynman = state.drawerModeByKey[key] === 'feynman';

  const defaultFallbacks = [t('defaultFollowUp1'), t('defaultFollowUp2')];
  const rawSuggestions = Array.isArray(suggestedFollowUps) && suggestedFollowUps.length
    ? suggestedFollowUps
    : defaultFallbacks;
  // Filter out questions the user already clicked in this thread
  const askedSet = new Set(thread.filter((m) => m.role === 'user').map((m) => m.text.trim()));
  const visibleSuggestions = rawSuggestions.filter((q) => !askedSet.has(q.trim()));

  const suggestionsHtml = visibleSuggestions.length
    ? `<div class="followup-suggestions">
         <div class="followup-suggestions-head">
           <span>${escapeHtml(t('suggestedFollowUpsLabel'))}</span>
         </div>
         <div class="followup-q-list">
           ${visibleSuggestions.map((q) => `<button type="button" class="followup-q-pill" data-suggest-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}
         </div>
       </div>`
    : '';

  drawer.innerHTML = `
    ${suggestionsHtml}
    <div class="drawer-prompts">
      <button type="button" class="drawer-prompt-chip" data-chip="example">${escapeHtml(t('chipExample'))}</button>
      <button type="button" class="drawer-prompt-chip" data-chip="transfer">${escapeHtml(t('chipTransfer'))}</button>
    </div>
    <div class="drawer-thread"></div>
    <form class="drawer-form">
      <textarea rows="2" placeholder="${escapeHtml(t('drawerPlaceholderFree'))}"></textarea>
      <button type="submit" class="btn-primary" ${isBusy ? 'disabled' : ''}>${escapeHtml(isBusy ? t('drawerBusy') : t('drawerSubmitFree'))}</button>
    </form>
  `;

  drawer.querySelectorAll('[data-suggest-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qTxt = btn.getAttribute('data-suggest-q') || '';
      if (!qTxt || state.drawerBusyKey === key) return;
      state.drawerModeByKey[key] = 'free';
      runFollowUp(key, { mode: 'free', userInput: qTxt, question, principle });
    });
  });

  const threadBox = drawer.querySelector('.drawer-thread');
  for (const msg of thread) {
    const mEl = document.createElement('div');
    mEl.className = `drawer-msg ${msg.role}`;
    mEl.innerHTML = `
      ${msg.tag ? `<div class="drawer-msg-tag">${escapeHtml(msg.tag)}</div>` : ''}
      <div>${renderInlineMd(msg.text)}</div>
    `;
    if (msg.role === 'user' && msg.isFeynman) {
      const foot = document.createElement('div');
      foot.className = 'drawer-msg-foot';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'mini-pill done';
      saveBtn.textContent = t('saveMyWords');
      saveBtn.addEventListener('click', () => onSaveThought(msg.text));
      foot.appendChild(saveBtn);
      mEl.appendChild(foot);
    } else if (msg.role === 'assistant') {
      const foot = document.createElement('div');
      foot.className = 'drawer-msg-foot';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'mini-pill';
      saveBtn.textContent = t('saveWithInsight');
      saveBtn.addEventListener('click', () => {
        const lastUser = [...thread].reverse().find((x) => x.role === 'user');
        onSaveThought(lastUser?.isFeynman ? lastUser.text : '');
      });
      foot.appendChild(saveBtn);
      mEl.appendChild(foot);
    }
    threadBox.appendChild(mEl);
  }

  if (isBusy) {
    const ld = document.createElement('div');
    ld.className = 'drawer-msg assistant';
    ld.innerHTML = `<span class="spinner" style="display:inline-block;vertical-align:middle;margin-right:8px;"></span>${escapeHtml(t('drawerThinking'))}`;
    threadBox.appendChild(ld);
  }

  drawer.querySelector('[data-chip="example"]').addEventListener('click', () => {
    runFollowUp(key, { mode: 'example', userInput: t('chipExample'), question, principle });
  });

  drawer.querySelector('[data-chip="transfer"]').addEventListener('click', () => {
    runFollowUp(key, { mode: 'transfer', userInput: t('chipTransfer'), question, principle });
  });

  const form = drawer.querySelector('.drawer-form');
  const ta = drawer.querySelector('textarea');
  ta.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
      ev.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const val = ta.value.trim();
    if (!val || state.drawerBusyKey === key) return;
    runFollowUp(key, { mode: 'free', userInput: val, question, principle });
  });

  return drawer;
}

function isActiveEngineConfigured() {
  const s = state.settings;
  const prov = s.provider || 'credits';
  if (prov === 'credits') return Boolean(s.creditsToken);
  if (prov === 'openrouter') return Boolean(s.openrouterApiKey);
  if (prov === 'openai') return Boolean(s.openaiApiKey);
  if (prov === 'gemini') return Boolean(s.geminiApiKey);
  if (prov === 'bridge') return Boolean(state.bridgeInfo?.available && (state.bridgeInfo.clis || []).length > 0);
  if (prov === 'ollama') return true;
  return false;
}

async function runExplore(rawQuestion) {
  const q = String(rawQuestion || '').trim();
  if (!q || state.exploring) return;

  if (!isActiveEngineConfigured()) {
    showToast(t('toastConnectEngineFirst'), 3600);
    openSettingsModal('ai');
    if ((state.settings.provider || 'credits') === 'credits') {
      setTimeout(() => $('creditsEmailInput')?.focus(), 120);
    }
    return;
  }

  state.view = 'explore';
  state.exploring = true;
  state.exploration = null;
  state.openedLensIds.clear();
  state.skippedLensIds.clear();
  state.collapsedDrawers.clear();
  state.savedLenses = {};
  state.drawerOpenFor = null;

  const existingIdx = state.recentQuestions.findIndex((c) => c.question === q);
  let chatEntry;
  if (existingIdx >= 0) {
    chatEntry = { ...state.recentQuestions[existingIdx], updatedAt: todayStr(), archived: false };
    state.recentQuestions.splice(existingIdx, 1);
  } else {
    chatEntry = {
      id: `chat-${Date.now()}`,
      question: q,
      updatedAt: todayStr(),
      archived: false,
      exploration: null,
    };
  }
  state.recentQuestions.unshift(chatEntry);
  state.recentQuestions = state.recentQuestions.slice(0, 30);
  state.activeRecentId = chatEntry.id;
  state.recentFilter = 'active';
  saveRecentQuestions(state.recentQuestions);

  renderAll();

  try {
    const res = await exploreQuestion({
      question: q,
      handbooks: state.handbooks,
      profile: state.profile,
      settings: state.settings,
      bridgeInfo: state.bridgeInfo,
      lang: state.lang,
    });
    state.exploration = res;
    recordUsageEvent({ kind: 'explore', estTokens: 2400 });
    const savedChat = state.recentQuestions.find((c) => c.id === chatEntry.id);
    if (savedChat) {
      savedChat.exploration = structuredClone(res);
      saveRecentQuestions(state.recentQuestions);
    }
  } catch (err) {
    showToast(`${err?.message || err}`, 4200);
  } finally {
    state.exploring = false;
    renderAll();
  }
}

async function runFollowUp(key, { mode, userInput, question, principle }) {
  if (!state.threadsByKey[key]) state.threadsByKey[key] = [];
  const tagMap = {
    example: t('tagExample'),
    transfer: t('tagTransfer'),
    feynman: t('tagFeynman'),
    simpler: t('tagSimpler'),
    free: '',
  };
  state.threadsByKey[key].push({
    role: 'user',
    tag: tagMap[mode] || '',
    text: userInput,
    isFeynman: mode === 'feynman',
  });
  state.drawerBusyKey = key;
  renderCurrentView();

  try {
    const reply = await followUpOnPrinciple({
      mode,
      userInput,
      question,
      principle,
      thread: state.threadsByKey[key].slice(0, -1),
      profile: state.profile,
      settings: state.settings,
      bridgeInfo: state.bridgeInfo,
      lang: state.lang,
    });
    state.threadsByKey[key].push({
      role: 'assistant',
      tag: mode === 'feynman' ? t('tagFeynmanFeedback') : '',
      text: reply,
    });
    recordUsageEvent({ kind: 'followUp', estTokens: 1100 });
  } catch (err) {
    state.threadsByKey[key].push({
      role: 'assistant',
      tag: t('tagNotice'),
      text: `${err?.message || err}`,
    });
  } finally {
    state.drawerBusyKey = null;
    renderCurrentView();
  }
}

function openHandbookUnit(handbookId, unitId = '') {
  state.view = 'handbook';
  state.activeHandbookId = handbookId;
  state.drawerOpenFor = null;
  if (unitId) {
    state.activeUnitIdByHb[handbookId] = unitId;
    if (state.hbViewMode === 'grid') state.hbViewMode = 'page';
  }
  renderAll();
  if (unitId && state.hbViewMode === 'all') {
    setTimeout(() => {
      document.getElementById(`hb-unit-${unitId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  } else {
    $('canvasScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function buildMultiLevelTree(units) {
  const root = { children: new Map(), items: [] };
  for (const unit of units || []) {
    const segs = splitSectionPath(unit.section);
    let node = root;
    let pathAcc = '';
    for (const seg of segs) {
      pathAcc = pathAcc ? `${pathAcc}/${seg}` : seg;
      if (!node.children.has(seg)) {
        node.children.set(seg, { name: seg, path: pathAcc, children: new Map(), items: [] });
      }
      node = node.children.get(seg);
    }
    node.items.push(unit);
  }
  return root;
}

function renderTreeNodes(container, treeNode, hb, activeUnitId) {
  // Render leaf items at this level
  for (const unit of treeNode.items) {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'toc-link' + (state.hbViewMode === 'page' && unit.id === activeUnitId ? ' active' : '');
    link.textContent = unit.title;
    link.title = unit.title;
    link.addEventListener('click', () => {
      state.activeUnitIdByHb[hb.id] = unit.id;
      if (state.hbViewMode === 'grid') state.hbViewMode = 'page';
      renderHandbookView();
      if (state.hbViewMode === 'all') {
        document.getElementById(`hb-unit-${unit.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        $('canvasScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    container.appendChild(link);
  }

  // Render child folders recursively (supports arbitrary nesting depth!)
  for (const child of treeNode.children.values()) {
    const isCollapsed = state.collapsedTreePaths.has(`${hb.id}::${child.path}`);
    const folderBtn = document.createElement('button');
    folderBtn.type = 'button';
    folderBtn.className = 'tree-folder-btn';
    folderBtn.innerHTML = `<span class="tree-caret">${isCollapsed ? '▸' : '▾'}</span><span>${escapeHtml(child.name)}</span>`;
    folderBtn.addEventListener('click', () => {
      const k = `${hb.id}::${child.path}`;
      if (state.collapsedTreePaths.has(k)) state.collapsedTreePaths.delete(k);
      else state.collapsedTreePaths.add(k);
      renderHandbookView();
    });
    container.appendChild(folderBtn);

    const childWrap = document.createElement('div');
    childWrap.className = 'tree-children' + (isCollapsed ? ' collapsed' : '');
    renderTreeNodes(childWrap, child, hb, activeUnitId);
    container.appendChild(childWrap);
  }
}

// ===== VIEW 2: Living Handbook =====
function renderHandbookView() {
  const hb = getActiveHandbook();
  const paper = $('handbookPaper');
  const toc = $('handbookToc');
  if (!paper || !toc) return;

  if (!hb) {
    paper.innerHTML = `<p style="color:var(--ink-muted);">${escapeHtml(t('hbSelectPrompt'))}</p>`;
    toc.innerHTML = '';
    return;
  }

  const units = hb.units || [];
  let activeUnitId = state.activeUnitIdByHb[hb.id];
  if (!units.some((u) => u.id === activeUnitId)) {
    activeUnitId = units[0]?.id || '';
    state.activeUnitIdByHb[hb.id] = activeUnitId;
  }
  const activeIdx = Math.max(0, units.findIndex((u) => u.id === activeUnitId));

  paper.innerHTML = '';

  const header = document.createElement('header');
  header.className = 'hb-header';
  const isEditingMeta = state.editingHbMetaId === hb.id;
  if (isEditingMeta) {
    header.innerHTML = `
      <div class="hb-edit-card">
        <input class="form-input" id="editHbTitleInp" type="text" placeholder="${escapeHtml(t('hbTitlePh'))}" value="${escapeHtml(hb.title)}" />
        <textarea class="form-input" id="editHbDescInp" rows="2" placeholder="${escapeHtml(t('hbDescPh'))}">${escapeHtml(hb.description || '')}</textarea>
        <div class="hb-edit-actions">
          <button type="button" class="btn-ghost" id="btnCancelHbMeta">${escapeHtml(t('cancel'))}</button>
          <button type="button" class="btn-primary" id="btnSaveHbMeta">${escapeHtml(t('save'))}</button>
        </div>
      </div>
    `;
    header.querySelector('#btnCancelHbMeta').addEventListener('click', () => {
      state.editingHbMetaId = null;
      renderHandbookView();
    });
    header.querySelector('#btnSaveHbMeta').addEventListener('click', async () => {
      const nextTitle = header.querySelector('#editHbTitleInp').value.trim();
      if (nextTitle) hb.title = nextTitle;
      hb.description = header.querySelector('#editHbDescInp').value.trim();
      hb.updatedAt = todayStr();
      hb.isDemoSeed = false;
      state.editingHbMetaId = null;
      await persistHandbooks(state.handbooks);
      showToast(t('toastSavedHbMeta'));
      renderAll();
    });
  } else {
    const hasUndoOrg = Boolean(state.undoOrganizeByHb[hb.id]);
    header.innerHTML = `
      <div class="hb-kicker">${escapeHtml(t('hbKicker'))}</div>
      <div class="hb-title-row">
        <h1 class="hb-page-title">${handbookIconSvg(hb, 22)}<span>${escapeHtml(hb.title)}</span></h1>
      </div>
      <p class="hb-desc">${escapeHtml(hb.description || t('hbDefaultDesc'))}</p>
      <div class="hb-controls-bar">
        <div class="hb-meta-bar" style="margin-top:0;">
          <span>${escapeHtml(t('hbMetaCount', { n: units.length }))}</span>
          <span>·</span>
          <span>${escapeHtml(t('hbMetaUpdated', { date: hb.updatedAt || todayStr() }))}</span>
          <button type="button" class="text-mini-btn" id="btnEditHbMeta">${escapeHtml(t('editHbMetaBtn'))}</button>
          ${hasUndoOrg ? `<button type="button" class="text-mini-btn" style="color:var(--accent);" id="btnUndoOrganize">↩ ${escapeHtml(t('organizeUndoBtn'))}</button>` : ''}
        </div>
        ${units.length > 0 ? `
          <div class="view-mode-seg" role="tablist">
            <button type="button" class="view-mode-btn${state.hbViewMode === 'page' ? ' active' : ''}" data-hb-mode="page">${escapeHtml(t('viewModePage'))}</button>
            <button type="button" class="view-mode-btn${state.hbViewMode === 'grid' ? ' active' : ''}" data-hb-mode="grid">${escapeHtml(t('viewModeGrid'))}</button>
            <button type="button" class="view-mode-btn${state.hbViewMode === 'all' ? ' active' : ''}" data-hb-mode="all">${escapeHtml(t('viewModeAll'))}</button>
          </div>
        ` : ''}
      </div>
    `;
    header.querySelector('#btnEditHbMeta')?.addEventListener('click', () => {
      state.editingHbMetaId = hb.id;
      renderHandbookView();
      paper.querySelector('#editHbTitleInp')?.focus();
    });
    header.querySelector('#btnUndoOrganize')?.addEventListener('click', async () => {
      const snap = state.undoOrganizeByHb[hb.id];
      if (!snap) return;
      hb.units = structuredClone(snap);
      delete state.undoOrganizeByHb[hb.id];
      hb.updatedAt = todayStr();
      await persistHandbooks(state.handbooks);
      showToast(t('toastUndoOrganize'));
      renderAll();
    });
    header.querySelectorAll('[data-hb-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.hbViewMode = btn.getAttribute('data-hb-mode') || 'page';
        renderHandbookView();
      });
    });
  }
  paper.appendChild(header);

  const unitsWrap = document.createElement('div');
  unitsWrap.className = 'hb-units';

  const hasAnySection = units.some((u) => splitSectionPath(u.section).length > 0);

  if (!units.length) {
    unitsWrap.innerHTML = `
      <div class="philosophy-card">
        <h3>${escapeHtml(t('hbEmptyTitle'))}</h3>
        <p>${escapeHtml(t('hbEmptyDesc'))}</p>
      </div>
    `;
  } else if (state.hbViewMode === 'page') {
    // Focused Single-Article Paged Reading!
    const curUnit = units[activeIdx];
    unitsWrap.appendChild(buildHandbookUnitEl(hb, curUnit));

    if (units.length > 1) {
      const prevUnit = activeIdx > 0 ? units[activeIdx - 1] : null;
      const nextUnit = activeIdx < units.length - 1 ? units[activeIdx + 1] : null;
      const pager = document.createElement('nav');
      pager.className = 'pager-bar';
      const shortTitle = (txt) => (txt.length > 16 ? `${txt.slice(0, 15)}…` : txt);
      pager.innerHTML = `
        <button type="button" class="btn-secondary pager-btn" id="btnPrevArticle" ${prevUnit ? '' : 'disabled'} title="${escapeHtml(prevUnit?.title || '')}">
          ${prevUnit ? `${escapeHtml(t('prevArticle'))} · ${escapeHtml(shortTitle(prevUnit.title))}` : escapeHtml(t('prevArticle'))}
        </button>
        <span class="pager-counter">${escapeHtml(t('articleCounter', { cur: activeIdx + 1, total: units.length }))}</span>
        <button type="button" class="btn-secondary pager-btn" id="btnNextArticle" ${nextUnit ? '' : 'disabled'} title="${escapeHtml(nextUnit?.title || '')}">
          ${nextUnit ? `${escapeHtml(shortTitle(nextUnit.title))} · ${escapeHtml(t('nextArticle'))}` : escapeHtml(t('nextArticle'))}
        </button>
      `;
      pager.querySelector('#btnPrevArticle')?.addEventListener('click', () => {
        if (!prevUnit) return;
        state.activeUnitIdByHb[hb.id] = prevUnit.id;
        renderHandbookView();
        $('canvasScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      });
      pager.querySelector('#btnNextArticle')?.addEventListener('click', () => {
        if (!nextUnit) return;
        state.activeUnitIdByHb[hb.id] = nextUnit.id;
        renderHandbookView();
        $('canvasScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      });
      unitsWrap.appendChild(pager);
    }
  } else if (state.hbViewMode === 'grid') {
    // Overview Preview Cards grouped cleanly by multi-level path!
    const groups = new Map();
    for (const unit of units) {
      const pathStr = splitSectionPath(unit.section).join(' / ') || t('uncategorizedSection');
      if (!groups.has(pathStr)) groups.set(pathStr, []);
      groups.get(pathStr).push(unit);
    }
    for (const [pathStr, list] of groups.entries()) {
      if (hasAnySection) {
        const secH = document.createElement('h2');
        secH.className = 'hb-section-heading';
        secH.textContent = pathStr;
        unitsWrap.appendChild(secH);
      }
      const grid = document.createElement('div');
      grid.className = 'hb-card-grid';
      for (const unit of list) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'hb-preview-card';
        const snippet = String(unit.body || '').replace(/\*\*/g, '').replace(/\n+/g, ' ').trim();
        card.innerHTML = `
          ${unit.domain ? `<span class="hb-unit-domain" style="align-self:flex-start;">${escapeHtml(unit.domain)}</span>` : ''}
          <h3>${escapeHtml(unit.title)}</h3>
          <p>${escapeHtml(snippet)}</p>
        `;
        card.addEventListener('click', () => {
          state.activeUnitIdByHb[hb.id] = unit.id;
          state.hbViewMode = 'page';
          renderHandbookView();
          $('canvasScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
        });
        grid.appendChild(card);
      }
      unitsWrap.appendChild(grid);
    }
  } else {
    // Continuous Full Reading with multi-level headings
    let prevPath = [];
    for (const unit of units) {
      const segs = splitSectionPath(unit.section);
      if (hasAnySection && segs.length) {
        let common = 0;
        while (common < prevPath.length && common < segs.length && prevPath[common] === segs[common]) common++;
        for (let d = common; d < segs.length; d++) {
          const secH = document.createElement('h2');
          secH.className = `hb-section-heading depth-${Math.min(2, d)}`;
          secH.textContent = segs[d];
          unitsWrap.appendChild(secH);
        }
        prevPath = segs;
      }
      unitsWrap.appendChild(buildHandbookUnitEl(hb, unit));
    }
  }
  paper.appendChild(unitsWrap);

  // Left Multi-Level Collapsible Tree Navigation
  toc.innerHTML = `<div class="toc-title">${escapeHtml(t('hbTreeTitle'))}</div>`;
  const tree = buildMultiLevelTree(units);
  renderTreeNodes(toc, tree, hb, activeUnitId);
}

function buildHandbookUnitEl(hb, unit) {
  const el = document.createElement('section');
  el.className = 'hb-unit';
  el.id = `hb-unit-${unit.id}`;

  const originBadge = escapeHtml(t('originBadge'));
  const originsHtml = (unit.origins || [])
    .map((q) => `<div class="hb-origin-pill"><span class="hb-origin-tag">${originBadge}</span><span>${escapeHtml(q)}</span></div>`)
    .join('');

  const isEditingUnit = state.editingUnitId === unit.id;
  const isEditingThought = state.editingThoughtUnitId === unit.id;
  const hasThought = Boolean(unit.thought && unit.thought.trim());

  const thoughtHtml = isEditingThought
    ? `
      <div class="thought-callout">
        <div class="thought-callout-head">
          <span>${escapeHtml(t('thoughtEditing'))}</span>
          <div>
            <button type="button" class="text-mini-btn" data-act="cancel-thought">${escapeHtml(t('cancel'))}</button>
            <button type="button" class="text-mini-btn" style="color:var(--accent);font-weight:600;" data-act="save-thought">${escapeHtml(t('save'))}</button>
          </div>
        </div>
        <textarea class="thought-edit-area" rows="3" placeholder="${escapeHtml(t('saveThoughtPh'))}">${escapeHtml(unit.thought || '')}</textarea>
      </div>
    `
    : hasThought
      ? `
      <div class="thought-callout">
        <div class="thought-callout-head">
          <span>${escapeHtml(t('thoughtLabel'))}</span>
          <button type="button" class="text-mini-btn" data-act="edit-thought">${escapeHtml(t('thoughtEditBtn'))}</button>
        </div>
        <p class="thought-callout-text">${escapeHtml(unit.thought)}</p>
      </div>
    `
      : '';

  const segs = splitSectionPath(unit.section);
  const pathCrumbHtml = segs.length
    ? `<div class="hb-path-crumb">${segs.map((s) => `<span>${escapeHtml(s)}</span>`).join(' <span>›</span> ')}</div>`
    : '';

  const mainContentHtml = isEditingUnit
    ? `
      <div class="hb-edit-card">
        <div class="form-row">
          <input class="form-input" data-field="domain" type="text" placeholder="${escapeHtml(t('unitDomainPh'))}" value="${escapeHtml(unit.domain || '')}" />
          <input class="form-input" data-field="section" type="text" placeholder="${escapeHtml(t('unitSectionPh'))}" value="${escapeHtml(unit.section || '')}" />
        </div>
        <input class="form-input" data-field="title" type="text" value="${escapeHtml(unit.title || '')}" />
        <textarea class="form-input" data-field="body" rows="6">${escapeHtml(unit.body || '')}</textarea>
        <div class="hb-edit-actions">
          <button type="button" class="btn-ghost" data-act="cancel-unit">${escapeHtml(t('cancel'))}</button>
          <button type="button" class="btn-primary" data-act="save-unit-edit">${escapeHtml(t('save'))}</button>
        </div>
      </div>
    `
    : `
      ${pathCrumbHtml}
      <div class="hb-unit-top">
        ${unit.domain ? `<span class="hb-unit-domain">${escapeHtml(unit.domain)}</span>` : '<span></span>'}
        <span class="hb-unit-date">${escapeHtml(unit.updatedAt || hb.updatedAt || todayStr())}</span>
      </div>
      <h2 class="hb-unit-title">${escapeHtml(unit.title)}</h2>
      ${originsHtml ? `<div class="hb-origin">${originsHtml}</div>` : ''}
      <div class="hb-unit-body" title="Double-click to edit" style="cursor:text;">${renderInlineMd(unit.body)}</div>
    `;

  el.innerHTML = `
    ${mainContentHtml}
    ${thoughtHtml}
    <div class="hb-unit-footer">
      <button type="button" class="unit-action-btn" data-act="edit-unit">${isEditingUnit ? '' : iconSvg('edit', 13)}<span>${escapeHtml(isEditingUnit ? t('cancel') : t('editUnitBtn'))}</span></button>
      ${!hasThought && !isEditingThought ? `<button type="button" class="unit-action-btn" data-act="edit-thought">${escapeHtml(t('thoughtAddBtn'))}</button>` : ''}
      <button type="button" class="unit-action-btn" data-act="drawer">${iconSvg('message', 13)}<span>${escapeHtml(state.drawerOpenFor === unit.id ? t('unitDrawerClose') : t('unitDrawerOpen'))}</span></button>
      <button type="button" class="unit-action-btn" data-act="card">${iconSvg('image', 13)}<span>${escapeHtml(t('unitCardBtn'))}</span></button>
      <button type="button" class="unit-action-btn danger" data-act="delete">${iconSvg('trash', 13)}<span>${escapeHtml(t('deleteBtn'))}</span></button>
    </div>
  `;

  el.querySelector('.hb-unit-body')?.addEventListener('dblclick', () => {
    state.editingUnitId = unit.id;
    renderHandbookView();
  });

  el.querySelector('[data-act="edit-unit"]')?.addEventListener('click', () => {
    state.editingUnitId = state.editingUnitId === unit.id ? null : unit.id;
    renderHandbookView();
    if (state.editingUnitId === unit.id) {
      el.querySelector('[data-field="body"]')?.focus();
    }
  });

  el.querySelector('[data-act="cancel-unit"]')?.addEventListener('click', () => {
    state.editingUnitId = null;
    renderHandbookView();
  });

  el.querySelector('[data-act="save-unit-edit"]')?.addEventListener('click', async () => {
    const nextTitle = el.querySelector('[data-field="title"]')?.value.trim();
    if (nextTitle) unit.title = nextTitle;
    unit.domain = el.querySelector('[data-field="domain"]')?.value.trim() || '';
    unit.section = el.querySelector('[data-field="section"]')?.value.trim() || '';
    unit.body = el.querySelector('[data-field="body"]')?.value.trim() || '';
    unit.updatedAt = todayStr();
    hb.updatedAt = todayStr();
    hb.isDemoSeed = false;
    state.editingUnitId = null;
    await persistHandbooks(state.handbooks);
    showToast(t('toastSavedUnitEdit'));
    renderAll();
  });

  el.querySelector('[data-act="edit-thought"]')?.addEventListener('click', () => {
    state.editingThoughtUnitId = unit.id;
    renderHandbookView();
    el.querySelector('.thought-edit-area')?.focus();
  });

  el.querySelector('[data-act="cancel-thought"]')?.addEventListener('click', () => {
    state.editingThoughtUnitId = null;
    renderHandbookView();
  });

  el.querySelector('[data-act="save-thought"]')?.addEventListener('click', async () => {
    const val = el.querySelector('.thought-edit-area')?.value.trim() || '';
    unit.thought = val;
    unit.updatedAt = todayStr();
    hb.updatedAt = todayStr();
    hb.isDemoSeed = false;
    state.editingThoughtUnitId = null;
    await persistHandbooks(state.handbooks);
    showToast(t('toastSavedThought'));
    renderHandbookView();
  });

  el.querySelector('[data-act="drawer"]').addEventListener('click', () => {
    state.drawerOpenFor = state.drawerOpenFor === unit.id ? null : unit.id;
    state.drawerModeByKey[unit.id] = 'free';
    renderHandbookView();
  });

  el.querySelector('[data-act="card"]').addEventListener('click', () => {
    openShareCardModal(hb, unit);
  });

  el.querySelector('[data-act="delete"]').addEventListener('click', async () => {
    if (!confirm(t('confirmDeleteUnit', { title: unit.title }))) return;
    hb.units = (hb.units || []).filter((u) => u.id !== unit.id);
    hb.updatedAt = todayStr();
    hb.isDemoSeed = false;
    await persistHandbooks(state.handbooks);
    showToast(t('toastDeletedUnit'));
    renderAll();
  });

  if (state.drawerOpenFor === unit.id) {
    el.appendChild(
      buildInlineDrawerEl(unit.id, {
        question: (unit.origins && unit.origins[0]) || unit.title,
        principle: unit,
        onSaveThought: async (thoughtText) => {
          if (thoughtText) {
            unit.thought = unit.thought ? `${unit.thought}\n${thoughtText}` : thoughtText;
            unit.updatedAt = todayStr();
            hb.updatedAt = todayStr();
            hb.isDemoSeed = false;
            await persistHandbooks(state.handbooks);
            showToast(t('toastSavedThought'));
            renderHandbookView();
          } else {
            state.editingThoughtUnitId = unit.id;
            renderHandbookView();
          }
        },
      })
    );
  }

  return el;
}

async function triggerOrganizeHandbook(hb) {
  const body = $('organizeModalBody');
  const confirmBtn = $('btnConfirmOrganize');
  if (!body) return;
  state.pendingOrganize = null;
  if (confirmBtn) confirmBtn.disabled = true;
  body.innerHTML = `<div class="loading-card"><span class="spinner"></span><span>${escapeHtml(t('organizeLoading', { title: hb.title }))}</span></div>`;
  openModal('organizeModal');

  try {
    const proposal = await organizeHandbook({
      handbook: hb,
      profile: state.profile,
      settings: state.settings,
      bridgeInfo: state.bridgeInfo,
      lang: state.lang,
    });
    state.pendingOrganize = { handbookId: hb.id, proposal };
    body.innerHTML = '';

    const sumP = document.createElement('p');
    sumP.className = 'gap-check-summary';
    sumP.style.margin = '0';
    sumP.textContent = proposal.summary || '';
    body.appendChild(sumP);

    const unitMap = new Map((hb.units || []).map((u) => [u.id, u]));
    for (const ch of proposal.chapters || []) {
      const card = document.createElement('div');
      card.className = 'organize-chapter-card';
      const itemsHtml = (ch.unitIds || [])
        .map((id) => unitMap.get(id))
        .filter(Boolean)
        .map((u) => `<li>${escapeHtml(u.title)}</li>`)
        .join('');
      card.innerHTML = `
        <strong>${escapeHtml(ch.title)}</strong>
        ${ch.reason ? `<p>${escapeHtml(ch.reason)}</p>` : ''}
        <ul>${itemsHtml}</ul>
      `;
      body.appendChild(card);
    }
    if (confirmBtn) confirmBtn.disabled = !(proposal.chapters && proposal.chapters.length);
  } catch (err) {
    body.innerHTML = `<p style="color:var(--danger);margin:0;">${escapeHtml(err?.message || String(err))}</p>`;
  }
}

async function applyPendingOrganize() {
  const pending = state.pendingOrganize;
  if (!pending) return;
  const hb = state.handbooks.find((h) => h.id === pending.handbookId);
  if (!hb) return;

  // Save 1-step undo snapshot
  state.undoOrganizeByHb[hb.id] = structuredClone(hb.units || []);

  const unitMap = new Map((hb.units || []).map((u) => [u.id, u]));
  const reordered = [];
  for (const ch of pending.proposal.chapters || []) {
    for (const id of ch.unitIds || []) {
      const u = unitMap.get(id);
      if (u) {
        u.section = ch.title;
        reordered.push(u);
      }
    }
  }
  if (reordered.length) {
    hb.units = reordered;
    hb.updatedAt = todayStr();
    hb.isDemoSeed = false;
    await persistHandbooks(state.handbooks);
  }
  state.pendingOrganize = null;
  closeModal('organizeModal');
  showToast(t('toastOrganized'));
  renderAll();
}

async function triggerGapCheck(hb) {
  state.gapCheckByHb[hb.id] = { loading: true };
  renderHandbookView();
  try {
    const res = await runHandbookGapCheck({
      handbook: hb,
      profile: state.profile,
      settings: state.settings,
      bridgeInfo: state.bridgeInfo,
      lang: state.lang,
    });
    state.gapCheckByHb[hb.id] = { loading: false, ...res };
  } catch (err) {
    delete state.gapCheckByHb[hb.id];
    showToast(`${err?.message || err}`, 3600);
  }
  renderHandbookView();
}

// ===== Save Unit Modal =====
function openSaveUnitModal(payload) {
  state.pendingSave = payload;
  const sel = $('saveUnitHandbook');
  const newInp = $('saveUnitNewHandbook');
  const mergeRow = $('saveUnitMergeRow');
  const mergeChk = $('saveUnitMergeCheck');
  const mergeLbl = $('saveUnitMergeLabel');

  sel.innerHTML = '';
  for (const hb of state.handbooks) {
    const opt = document.createElement('option');
    opt.value = hb.id;
    opt.textContent = hb.title;
    sel.appendChild(opt);
  }
  const createOpt = document.createElement('option');
  createOpt.value = '__NEW__';
  createOpt.textContent = t('saveNewHbOpt');
  sel.appendChild(createOpt);

  if (payload.suggestedHandbookId && state.handbooks.some((h) => h.id === payload.suggestedHandbookId)) {
    sel.value = payload.suggestedHandbookId;
    newInp.style.display = 'none';
  } else {
    sel.value = '__NEW__';
    newInp.style.display = '';
    newInp.value = payload.suggestedHandbookTitle || 'My Handbook';
  }

  const relHb = state.handbooks.find((h) => h.id === payload.relatedHandbookId);
  const relUnit = relHb?.units?.find((u) => u.id === payload.relatedUnitId);
  if (relHb && relUnit) {
    mergeRow.style.display = '';
    mergeChk.checked = false;
    mergeLbl.textContent = t('saveMergeText', { hb: relHb.title, unit: relUnit.title });
  } else {
    mergeRow.style.display = 'none';
    mergeChk.checked = false;
  }

  $('saveUnitTitle').value = payload.title || '';
  $('saveUnitBody').value = payload.body || '';
  $('saveUnitThought').value = payload.thought || '';
  openModal('saveUnitModal');
  $('saveUnitThought')?.focus();
}

async function confirmSaveUnit() {
  const payload = state.pendingSave;
  if (!payload) return;

  const selVal = $('saveUnitHandbook').value;
  const mergeChecked = $('saveUnitMergeCheck').checked;
  const title = $('saveUnitTitle').value.trim() || payload.title || 'Untitled Principle';
  const body = $('saveUnitBody').value.trim() || payload.body || '';
  const thought = $('saveUnitThought').value.trim();

  let targetHb = null;

  if (mergeChecked && payload.relatedHandbookId && payload.relatedUnitId) {
    targetHb = state.handbooks.find((h) => h.id === payload.relatedHandbookId);
    const targetUnit = targetHb?.units?.find((u) => u.id === payload.relatedUnitId);
    if (targetHb && targetUnit) {
      if (payload.originQuestion && !targetUnit.origins.includes(payload.originQuestion)) {
        targetUnit.origins.push(payload.originQuestion);
      }
      targetUnit.body = `${targetUnit.body}\n\n**${title}**\n${body}`;
      if (thought) {
        targetUnit.thought = targetUnit.thought ? `${targetUnit.thought}\n\n${thought}` : thought;
      }
      targetUnit.updatedAt = todayStr();
      targetHb.updatedAt = todayStr();
      targetHb.isDemoSeed = false;
      await persistHandbooks(state.handbooks);
      closeModal('saveUnitModal');
      if (payload.lensId) {
        state.savedLenses[payload.lensId] = {
          handbookId: targetHb.id,
          handbookTitle: targetHb.title,
          unitId: targetUnit.id,
        };
      }
      // Stay on Explore page so the user can keep probing & asking; provide 1-click jump!
      showToast(t('toastMerged', { title: targetHb.title }), 4200, {
        label: t('viewHandbookNow'),
        onClick: () => openHandbookUnit(targetHb.id, targetUnit.id),
      });
      renderAll();
      return;
    }
  }

  if (selVal === '__NEW__') {
    const newTitle = $('saveUnitNewHandbook').value.trim() || 'My Handbook';
    targetHb = {
      id: `hb-${Date.now()}`,
      slug: slugify(newTitle, `hb-${Date.now()}`),
      icon: 'book',
      emoji: '',
      title: newTitle,
      description: t('hbDefaultDesc'),
      updatedAt: todayStr(),
      isDemoSeed: false,
      units: [],
    };
    state.handbooks.unshift(targetHb);
  } else {
    targetHb = state.handbooks.find((h) => h.id === selVal) || state.handbooks[0];
  }

  const newUnit = {
    id: `u-${Date.now()}`,
    title,
    domain: payload.domain || 'Principle',
    section: payload.section || '',
    keywords: [title.slice(0, 6), payload.domain || ''].filter(Boolean),
    origins: payload.originQuestion ? [payload.originQuestion] : [],
    body,
    thought,
    updatedAt: todayStr(),
  };

  targetHb.units.push(newUnit);
  targetHb.updatedAt = todayStr();
  targetHb.isDemoSeed = false;
  await persistHandbooks(state.handbooks);
  closeModal('saveUnitModal');
  if (payload.lensId) {
    state.savedLenses[payload.lensId] = {
      handbookId: targetHb.id,
      handbookTitle: targetHb.title,
      unitId: newUnit.id,
    };
  }
  // Stay on Explore page so user is never interrupted while exploring lenses!
  showToast(t('toastSavedUnit', { title: targetHb.title }), 4200, {
    label: t('viewHandbookNow'),
    onClick: () => openHandbookUnit(targetHb.id, newUnit.id),
  });
  renderAll();
}

// ===== Export & Merge Studio Modal =====
function openExportStudioModal(hb) {
  state.exportStudio = {
    title: hb.title || 'My Handbook',
    description: hb.description || '',
    emoji: hb.emoji || '📘',
    items: (hb.units || []).map((u) => ({
      key: `${hb.id}::${u.id}`,
      checked: true,
      handbookId: hb.id,
      handbookTitle: hb.title,
      unit: structuredClone(u),
    })),
  };

  $('exportMergedTitle').value = state.exportStudio.title;
  $('exportMergedDesc').value = state.exportStudio.description;
  $('exportOptHierarchy').checked = true;
  $('exportOptOrigins').checked = true;
  $('exportOptThoughts').checked = true;

  const addSel = $('exportAddHbSelect');
  addSel.innerHTML = `<option value="">${escapeHtml(t('exportAddOtherHb'))}</option>`;
  for (const other of state.handbooks) {
    if (other.id === hb.id || !(other.units || []).length) continue;
    const opt = document.createElement('option');
    opt.value = other.id;
    opt.textContent = `${other.title} (${(other.units || []).length})`;
    addSel.appendChild(opt);
  }

  renderExportStudioList();
  openModal('exportStudioModal');
}

function renderExportStudioList() {
  const studio = state.exportStudio;
  const listEl = $('exportNotesList');
  const countEl = $('exportSelectedCount');
  if (!studio || !listEl) return;

  const checkedCount = studio.items.filter((x) => x.checked).length;
  if (countEl) countEl.textContent = t('exportSelectedCount', { n: checkedCount });

  listEl.innerHTML = '';
  studio.items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'export-note-row';
    const subParts = [item.handbookTitle, item.unit.section].filter(Boolean).join(' · ');
    row.innerHTML = `
      <input type="checkbox" ${item.checked ? 'checked' : ''} />
      <div class="export-note-info">
        <strong>${escapeHtml(item.unit.title)}</strong>
        <small>${escapeHtml(subParts || item.unit.domain || '')}</small>
      </div>
      <div class="export-note-order-btns">
        <button type="button" class="export-mini-btn" data-dir="up" title="${escapeHtml(t('moveUp'))}" ${idx === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="export-mini-btn" data-dir="down" title="${escapeHtml(t('moveDown'))}" ${idx === studio.items.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="export-mini-btn" data-dir="rm" title="${escapeHtml(t('removeFromList'))}">✕</button>
      </div>
    `;
    row.querySelector('input[type="checkbox"]').addEventListener('change', (ev) => {
      item.checked = ev.target.checked;
      renderExportStudioList();
    });
    row.querySelector('[data-dir="up"]').addEventListener('click', () => {
      if (idx <= 0) return;
      [studio.items[idx - 1], studio.items[idx]] = [studio.items[idx], studio.items[idx - 1]];
      renderExportStudioList();
    });
    row.querySelector('[data-dir="down"]').addEventListener('click', () => {
      if (idx >= studio.items.length - 1) return;
      [studio.items[idx], studio.items[idx + 1]] = [studio.items[idx + 1], studio.items[idx]];
      renderExportStudioList();
    });
    row.querySelector('[data-dir="rm"]').addEventListener('click', () => {
      studio.items.splice(idx, 1);
      renderExportStudioList();
    });
    listEl.appendChild(row);
  });
}

function runStudioExport(format) {
  const studio = state.exportStudio;
  if (!studio) return;
  const selectedUnits = studio.items.filter((x) => x.checked).map((x) => x.unit);
  if (!selectedUnits.length) {
    showToast(t('toastNeedOneNote'));
    return;
  }
  const title = $('exportMergedTitle').value.trim() || studio.title || 'WhyPen Handbook';
  const description = $('exportMergedDesc').value.trim();
  const opts = {
    keepHierarchy: $('exportOptHierarchy').checked,
    includeOrigins: $('exportOptOrigins').checked,
    includeThoughts: $('exportOptThoughts').checked,
  };
  const compiled = {
    id: `export-${Date.now()}`,
    slug: slugify(title, 'handbook'),
    emoji: studio.emoji || '📘',
    title,
    description,
    updatedAt: todayStr(),
    units: selectedUnits,
  };

  if (format === 'html') {
    exportHandbookInteractiveHtml(compiled, state.lang, opts);
    showToast(t('toastExportHtml'));
  } else if (format === 'md') {
    exportHandbookMarkdown(compiled, state.lang, opts);
    showToast(t('toastExportMd'));
  } else if (format === 'pdf') {
    exportHandbookPdf(compiled, state.lang, opts);
  }
  closeModal('exportStudioModal');
}

// ===== Share Card Modal =====
function openShareCardModal(hb, unit) {
  const canvas = $('shareCardCanvas');
  renderThinkingCardToCanvas(canvas, { handbookTitle: hb.title, unit, lang: state.lang });
  state.shareCardFilename = `whypen-${slugify(unit.title, 'card')}.png`;
  openModal('shareCardModal');
}

// ===== Settings & Profile Modals =====
function syncProviderPanels(selected) {
  if ($('panelCredits')) $('panelCredits').style.display = selected === 'credits' ? '' : 'none';
  $('panelOpenrouter').style.display = selected === 'openrouter' ? '' : 'none';
  $('panelBridge').style.display = selected === 'bridge' ? '' : 'none';
  $('panelOpenai').style.display = selected === 'openai' ? '' : 'none';
  $('panelGemini').style.display = selected === 'gemini' ? '' : 'none';
  $('panelOllama').style.display = selected === 'ollama' ? '' : 'none';
}

function getCreditsGatewayBase() {
  const inputVal = $('creditsGatewayUrl')?.value?.trim();
  const raw = inputVal || state.settings.creditsGatewayUrl || 'https://collab.lemmapen.com';
  return raw.replace(/\/+$/, '');
}

function renderCreditsSettingsState() {
  const s = state.settings;
  const box = $('creditsStatusBox');
  const authForm = $('creditsAuthForm');
  const refreshBtn = $('btnCreditsRefresh');
  const topupBtn = $('btnCreditsGoTopup');
  const logoutBtn = $('btnCreditsLogout');
  if (!box) return;

  if (s.creditsToken) {
    box.innerHTML = t('creditsConnectedMsg', {
      email: escapeHtml(s.creditsEmail || 'Account'),
      balance: escapeHtml(s.creditsBalance ?? '—'),
    });
    if (authForm) authForm.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = '';
    if (topupBtn) topupBtn.style.display = '';
    if (logoutBtn) logoutBtn.style.display = '';
  } else {
    box.innerHTML = t('creditsDisconnectedMsg');
    if (authForm) authForm.style.display = '';
    if (refreshBtn) refreshBtn.style.display = 'none';
    if (topupBtn) topupBtn.style.display = 'none';
    if (logoutBtn) logoutBtn.style.display = 'none';
  }
}

async function refreshCreditsBalance(silent = false) {
  if (!state.settings.creditsToken) return null;
  try {
    const res = await fetch(`${getCreditsGatewayBase()}/api/credits/me`, {
      headers: { Authorization: `Bearer ${state.settings.creditsToken}` },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data.user) {
      if (data.freePool) state.creditsFreePool = data.freePool;
      state.settings = saveSettings({
        ...state.settings,
        creditsEmail: data.user.email || state.settings.creditsEmail,
        creditsBalance: Number(data.user.balanceCredits ?? 0),
      });
      renderCreditsSettingsState();
      renderUsageSettingsTab();
      renderSidebar();
      return data.user;
    }
    if (res.status === 401 && !silent) {
      showToast('Session expired. Please sign in again.', 3200);
    }
  } catch (err) {
    if (!silent) showToast(err?.message || 'Failed to reach Credits gateway', 3200);
  }
  return null;
}

async function startCreditPackCheckout(packId) {
  if (!state.settings.creditsToken) {
    showToast(t('toastCreditsSignInFirst'), 3600);
    const creditsRadio = document.querySelector('input[name="aiProvider"][value="credits"]');
    if (creditsRadio) {
      creditsRadio.checked = true;
      syncProviderPanels('credits');
    }
    switchSettingsTab('ai');
    $('creditsEmailInput')?.focus();
    return;
  }

  try {
    const returnUrl = `${location.origin}${location.pathname}`;
    const res = await fetch(`${getCreditsGatewayBase()}/api/credits/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.settings.creditsToken}`,
      },
      body: JSON.stringify({ packId, returnUrl, app: 'whypen' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.checkoutUrl) {
      throw new Error(data?.error || `Checkout failed (HTTP ${res.status})`);
    }
    let parsedCheckout;
    try { parsedCheckout = new URL(data.checkoutUrl); } catch { parsedCheckout = null; }
    if (!parsedCheckout || parsedCheckout.protocol !== 'https:') {
      throw new Error('Invalid checkout URL protocol');
    }
    window.open(parsedCheckout.href, '_blank', 'noopener,noreferrer');
  } catch (err) {
    showToast(err?.message || 'Checkout unavailable', 4000);
  }
}

function renderOpenrouterSettingsState() {
  const key = state.settings.openrouterApiKey || '';
  const box = $('openrouterStatusBox');
  const loginBtn = $('btnOpenrouterLogin');
  const logoutBtn = $('btnOpenrouterLogout');
  if (!box) return;
  if (key) {
    box.innerHTML = t('orConnectedMsg', { key: escapeHtml(maskApiKey(key)) });
    if (loginBtn) loginBtn.textContent = t('orLoginBtn');
    if (logoutBtn) logoutBtn.style.display = '';
  } else {
    box.innerHTML = t('orDisconnectedMsg');
    if (loginBtn) loginBtn.textContent = t('orLoginBtn');
    if (logoutBtn) logoutBtn.style.display = 'none';
  }
}

const SUPPORTED_CLI_GUIDES = [
  {
    id: 'claude',
    name: 'Claude Code',
    sub: 'Claude Pro / Max',
    cmd: 'npm i -g @anthropic-ai/claude-code',
    url: 'https://docs.anthropic.com/en/docs/claude-code',
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    sub: 'ChatGPT Plus / Pro',
    cmd: 'npm i -g @openai/codex',
    url: 'https://github.com/openai/codex',
  },
  {
    id: 'gemini',
    name: 'Google Gemini CLI',
    sub: 'Google Account Free / Pro',
    cmd: 'npm i -g @google/gemini-cli',
    url: 'https://github.com/google-gemini/gemini-cli',
  },
  {
    id: 'agy',
    name: 'Antigravity CLI',
    sub: 'Antigravity Account',
    cmd: 'agy --version',
    url: 'https://lemmapen.com',
  },
];

async function copyCliCommand(cmd) {
  try {
    await navigator.clipboard.writeText(cmd);
    showToast(t('toastCopiedCmd', { cmd }), 2400);
  } catch {
    showToast(cmd, 3000);
  }
}

function renderBridgeSettingsState() {
  const s = state.settings;
  const bInfo = state.bridgeInfo;
  const bBox = $('bridgeStatusBox');
  const bSel = $('bridgeCliSelect');
  const guideBox = $('bridgeSetupGuide');
  const cliGrid = $('bridgeCliGuideGrid');
  const cliDetails = $('bridgeCliGuideDetails');
  if (!bBox || !bSel) return;
  bSel.innerHTML = '';

  const installedIds = new Set((bInfo?.clis || []).map((c) => c.id));

  if (bInfo?.available) {
    const cliList = bInfo.clis || [];
    const modeLbl = bInfo.mode === 'tray' ? 'Tray Helper' : 'Local Bridge';
    if (cliList.length > 0) {
      bBox.innerHTML = t('bridgeConnectedMsg', {
        mode: escapeHtml(modeLbl),
        dir: escapeHtml(bInfo.notebooksDir || ''),
        n: cliList.length,
      });
      if (guideBox) guideBox.style.display = 'none';
    } else {
      bBox.innerHTML = t('bridgeConnectedNoCliMsg', {
        dir: escapeHtml(bInfo.notebooksDir || ''),
      });
      if (guideBox) guideBox.style.display = 'none';
      if (cliDetails) cliDetails.open = true;
    }
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = cliList.length ? t('bridgeAutoOption', { name: cliList[0].label }) : t('bridgeAutoEmpty');
    bSel.appendChild(autoOpt);
    for (const c of cliList) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.label} (${c.command})`;
      bSel.appendChild(opt);
    }
    bSel.value = s.bridgeCli || 'auto';
  } else {
    const probe = getBridgeLastProbeStatus();
    bBox.innerHTML = probe?.blockedByLna ? t('bridgeLnaBlockedMsg') : t('bridgeOfflineMsg');
    if (guideBox) {
      const ua = navigator.userAgent || '';
      const isMacOs = /Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua);
      const isWinOs = /Windows/i.test(ua);
      const step1Key = isMacOs ? 'bridgeGuideStep1Mac' : isWinOs ? 'bridgeGuideStep1Win' : 'bridgeGuideStep1';
      const macBtn = `<a class="preset-chip${isMacOs ? ' preset-chip-accent' : ''}" href="https://github.com/LemmaPen/WhyPen/releases/latest/download/WhyPen-Helper-mac-universal.zip" target="_blank" rel="noopener">${escapeHtml(t('bridgeDownloadMacBtn'))}</a>`;
      const winBtn = `<a class="preset-chip${isWinOs ? ' preset-chip-accent' : ''}" href="https://github.com/LemmaPen/WhyPen/releases/latest/download/WhyPen-Helper-win-x64.exe" target="_blank" rel="noopener">${escapeHtml(t('bridgeDownloadWinBtn'))}</a>`;
      const dlButtons = isMacOs ? `${macBtn}${winBtn}` : `${winBtn}${macBtn}`;
      guideBox.style.display = '';
      guideBox.innerHTML = `
        <ol class="bridge-guide-steps">
          <li>${t(step1Key)}</li>
          <li>${t('bridgeGuideStep2')}</li>
        </ol>
        <div class="bridge-guide-actions">
          ${dlButtons}
          <a class="preset-chip" href="http://127.0.0.1:3876/" target="_blank" rel="noopener">${escapeHtml(t('bridgeOpenLocalBtn'))}</a>
          <button type="button" class="preset-chip" data-copy-cmd="npx github:LemmaPen/WhyPen">${iconSvg('copy', 12)}<span>${escapeHtml(t('bridgeCopyNpxBtn'))}</span></button>
        </div>
      `;
      guideBox.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
        btn.addEventListener('click', () => copyCliCommand(btn.getAttribute('data-copy-cmd') || ''));
      });
    }
    const opt = document.createElement('option');
    opt.value = 'auto';
    opt.textContent = t('bridgeNotDetected');
    bSel.appendChild(opt);
  }

  if (cliGrid) {
    cliGrid.innerHTML = SUPPORTED_CLI_GUIDES.map((item) => {
      const isInstalled = installedIds.has(item.id);
      return `
        <div class="cli-install-item">
          <div class="cli-install-head">
            <strong>${escapeHtml(item.name)}${isInstalled ? ` <span style="color:var(--teal);font-weight:600;display:inline-flex;align-items:center;gap:3px;">${iconSvg('check', 12)}${escapeHtml(t('bridgeInstalledBadge'))}</span>` : ''}</strong>
            <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(t('bridgeDocsLink'))}</a>
          </div>
          <small style="color:var(--ink-muted);font-size:11px;">${escapeHtml(item.sub)}</small>
          <div class="cli-install-cmd">
            <code title="${escapeHtml(item.cmd)}">${escapeHtml(item.cmd)}</code>
            <button type="button" class="cli-copy-btn" data-copy-cmd="${escapeHtml(item.cmd)}">${escapeHtml(t('bridgeCopyBtn'))}</button>
          </div>
        </div>
      `;
    }).join('');
    cliGrid.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
      btn.addEventListener('click', () => copyCliCommand(btn.getAttribute('data-copy-cmd') || ''));
    });
  }
}

let _openrouterQuotaCache = null;

async function fetchOpenrouterQuota(apiKey) {
  if (!apiKey) return null;
  try {
    const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const d = json?.data || json;
    return {
      usage: Number(d?.usage || 0),
      limit: d?.limit != null ? Number(d.limit) : null,
      limitRemaining: d?.limit_remaining != null ? Number(d.limit_remaining) : null,
      isFreeTier: Boolean(d?.is_free_tier),
    };
  } catch {
    return null;
  }
}

function formatCompactNum(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

function switchSettingsTab(tab = 'ai') {
  document.querySelectorAll('.settings-nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-settings-tab') === tab);
  });
  const map = {
    ai: 'settingsTabAi',
    usage: 'settingsTabUsage',
    profile: 'settingsTabProfile',
    appearance: 'settingsTabAppearance',
    workspace: 'settingsTabWorkspace',
  };
  for (const [k, id] of Object.entries(map)) {
    const el = $(id);
    if (el) el.style.display = k === tab ? '' : 'none';
  }
  if (tab === 'usage') renderUsageSettingsTab();
  if (tab === 'appearance') renderAppearanceSettingsTab();
  if (tab === 'workspace') renderUpdateUi();
}

// ============================================================
// In-App Update Check & One-Click Web Refresh Update
// ============================================================
function isLocalHostOrigin() {
  const h = String(location.hostname || '').toLowerCase();
  return location.protocol === 'file:' || h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function compareSemver(a, b) {
  const parse = (v) =>
    String(v || '0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function renderUpdateUi() {
  const u = state.update;
  const titleEl = $('wsUpdateTitle');
  const statusEl = $('wsUpdateStatus');
  const btnEl = $('btnCheckUpdates');
  const aboutEl = $('wsAboutVersion');
  const sbBtn = $('btnSidebarUpdate');
  const sbTitle = $('sidebarUpdateTitle');
  const sbSub = $('sidebarUpdateSub');
  const mobileMenuBtn = $('btnOpenSidebar');

  if (aboutEl) aboutEl.textContent = `WhyPen v${APP_VERSION} · MIT Open Source`;

  if (titleEl && statusEl && btnEl) {
    statusEl.classList.remove('is-ok', 'is-new');
    btnEl.disabled = u.status === 'checking';

    if (u.status === 'checking') {
      titleEl.textContent = `WhyPen v${APP_VERSION}`;
      statusEl.textContent = t('wsUpdateChecking');
      btnEl.className = 'btn-secondary';
      btnEl.textContent = t('wsUpdateChecking');
    } else if (u.status === 'available' && u.latestVersion) {
      titleEl.textContent = `WhyPen v${APP_VERSION} → v${u.latestVersion}`;
      const baseMsg = u.canReloadInPlace
        ? t('wsUpdateAvailable', { version: u.latestVersion })
        : t('wsUpdateAvailableLocal', { version: u.latestVersion });
      statusEl.textContent = u.notes ? `${baseMsg} · ${u.notes}` : baseMsg;
      statusEl.classList.add('is-new');
      btnEl.className = 'btn-primary';
      btnEl.textContent = u.canReloadInPlace
        ? t('wsRefreshUpdateBtn', { version: u.latestVersion })
        : t('wsDownloadUpdateBtn', { version: u.latestVersion });
    } else if (u.status === 'uptodate') {
      titleEl.textContent = t('wsUpdateUpToDate', { version: APP_VERSION });
      statusEl.textContent = t('wsUpdateUpToDateSub');
      statusEl.classList.add('is-ok');
      btnEl.className = 'btn-secondary';
      btnEl.textContent = t('wsCheckUpdateBtn');
    } else if (u.status === 'error') {
      titleEl.textContent = `WhyPen v${APP_VERSION}`;
      statusEl.textContent = t('wsUpdateError');
      btnEl.className = 'btn-secondary';
      btnEl.textContent = t('wsCheckUpdateBtn');
    } else {
      titleEl.textContent = `WhyPen v${APP_VERSION}`;
      statusEl.textContent = t('wsUpdateIdle');
      btnEl.className = 'btn-secondary';
      btnEl.textContent = t('wsCheckUpdateBtn');
    }
  }

  const hasUpdate = u.status === 'available' && Boolean(u.latestVersion);
  if (sbBtn) {
    sbBtn.style.display = hasUpdate ? '' : 'none';
    if (hasUpdate) {
      const subText = u.canReloadInPlace
        ? t('sidebarUpdateSubWeb', { version: u.latestVersion })
        : t('sidebarUpdateSubLocal', { version: u.latestVersion });
      if (sbTitle) sbTitle.textContent = t('sidebarUpdateTitle');
      if (sbSub) sbSub.textContent = subText;
      const tip = u.notes ? `${t('sidebarUpdateTitle')} · ${subText} — ${u.notes}` : `${t('sidebarUpdateTitle')} · ${subText}`;
      sbBtn.title = tip;
      sbBtn.setAttribute('aria-label', tip);
    }
  }
  if (mobileMenuBtn) {
    mobileMenuBtn.classList.toggle('has-update', hasUpdate);
  }
}

async function fetchVersionManifest(url, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}_t=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || (!data.version && !data.ok)) return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkForUpdates({ silent = false } = {}) {
  if (state.update.status === 'checking') return;
  if (!silent) {
    state.update.status = 'checking';
    renderUpdateUi();
  }

  const localOrigin = isLocalHostOrigin();
  const sameOriginData = location.protocol === 'file:' ? null : await fetchVersionManifest('./version.json', 4000);
  let best = sameOriginData;
  let canReloadInPlace = true;

  // On localhost, if the local build already has a newer version (e.g., after `git pull`), reload in place.
  // Otherwise, ask the local bridge to check the public WhyPen manifest (offline-safe, zero browser CORS errors).
  if (localOrigin) {
    const localNewer = sameOriginData && compareSemver(sameOriginData.version, APP_VERSION) > 0;
    if (!localNewer && state.bridgeInfo?.available) {
      const bridgeCheck = await fetchVersionManifest('/api/check-update', 4500);
      const remoteData = bridgeCheck?.remote || null;
      if (remoteData && compareSemver(remoteData.version, APP_VERSION) > 0) {
        best = remoteData;
        canReloadInPlace = false;
      }
    }
  }

  state.update.lastCheckedAt = Date.now();
  if (!best) {
    if (!silent) {
      state.update.status = 'error';
      renderUpdateUi();
      showToast(t('toastUpdateCheckFailed'));
    }
    return;
  }

  if (compareSemver(best.version, APP_VERSION) > 0) {
    state.update.status = 'available';
    state.update.latestVersion = String(best.version).replace(/^v/i, '');
    state.update.notes = String(best.notes || '').slice(0, 120);
    state.update.downloadUrl = String(best.downloadUrl || RELEASES_URL);
    state.update.canReloadInPlace = canReloadInPlace;
    state.update.dismissed = false;
    renderUpdateUi();
    if (!silent) showToast(t('toastUpdateAvailable', { version: state.update.latestVersion }));
  } else {
    state.update.status = 'uptodate';
    state.update.latestVersion = APP_VERSION;
    state.update.notes = '';
    state.update.canReloadInPlace = true;
    renderUpdateUi();
    if (!silent) showToast(t('toastUpToDate', { version: APP_VERSION }));
  }
}

async function applyDetectedUpdate() {
  const u = state.update;
  if (u.status !== 'available') {
    await checkForUpdates({ silent: false });
    return;
  }
  if (!u.canReloadInPlace) {
    window.open(u.downloadUrl || RELEASES_URL, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    if ('caches' in window && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  const nextUrl = new URL(location.href);
  nextUrl.searchParams.set('_upd', String(Date.now()));
  location.replace(nextUrl.toString());
}

function renderUsageSettingsTab() {
  const card = $('usageQuotaCard');
  const grid = $('usageStatsGrid');
  const s = state.settings;
  const prov = s.provider || 'credits';

  if (card) {
    let title = '';
    let pill = '';
    let pillCls = 'usage-quota-pill';
    let barPct = 100;
    let note = '';
    let showRefresh = false;

    if (prov === 'credits') {
      const bal = Number(s.creditsBalance ?? 0);
      const fp = state.creditsFreePool;
      title = `${t('provCreditsTitle')}${s.creditsEmail ? ` · ${s.creditsEmail}` : ''}`;
      showRefresh = Boolean(s.creditsToken);
      if (!s.creditsToken) {
        pill = t('creditsPillOffline');
        pillCls = 'usage-quota-pill amber';
        barPct = 0;
        note = t('usageCreditsSignedOut');
      } else if (bal > 0) {
        pill = `${bal.toLocaleString()} ${t('creditsUnit')}`;
        pillCls = bal > 100 ? 'usage-quota-pill' : 'usage-quota-pill amber';
        barPct = Math.min(100, Math.max(4, Math.round((bal / 3000) * 100)));
        note = t('usageCreditsApprox', { n: Math.floor(bal / 20) });
      } else if (fp && fp.enabled) {
        const rem = Number(fp.userRemaining || 0);
        const lim = Math.max(1, Number(fp.userLimit || 3));
        const gRem = Number(fp.globalRemaining || 0);
        const gLim = Number(fp.globalLimit || 90);
        pill = t('freePoolPillShort', { rem, lim });
        pillCls = rem > 0 ? 'usage-quota-pill' : 'usage-quota-pill amber';
        barPct = Math.round((rem / lim) * 100);
        note = rem > 0
          ? t('usageCreditsFreeActive', { gRem, gLim })
          : t('usageCreditsFreeExhausted');
      } else {
        pill = `0 ${t('creditsUnit')}`;
        pillCls = 'usage-quota-pill amber';
        barPct = 0;
        note = t('usageCreditsZero');
      }
    } else if (prov === 'bridge') {
      const cliName = s.bridgeCli && s.bridgeCli !== 'auto'
        ? s.bridgeCli
        : (state.bridgeInfo?.clis?.[0]?.label || 'Local CLI');
      title = `${t('provBridgeTitle')} · ${cliName}`;
      pill = t('usageUnlimited');
      barPct = 100;
      note = t('usageBridgeNote');
    } else if (prov === 'ollama') {
      title = `${t('provOllamaTitle')} · ${s.ollamaModel || 'local'}`;
      pill = t('usageUnlimited');
      barPct = 100;
      note = t('usageOllamaNote');
    } else if (prov === 'openrouter') {
      title = `OpenRouter · ${s.openrouterModel || 'openrouter/free'}`;
      showRefresh = Boolean(s.openrouterApiKey);
      if (_openrouterQuotaCache && _openrouterQuotaCache.limit != null && _openrouterQuotaCache.limit > 0) {
        const rem = Math.max(0, _openrouterQuotaCache.limitRemaining ?? (_openrouterQuotaCache.limit - _openrouterQuotaCache.usage));
        barPct = Math.min(100, Math.round((rem / _openrouterQuotaCache.limit) * 100));
        pill = `$${rem.toFixed(3)} / $${_openrouterQuotaCache.limit.toFixed(2)}`;
        note = t('usageOrUsed', { used: _openrouterQuotaCache.usage.toFixed(4), rem: rem.toFixed(4) });
      } else if (_openrouterQuotaCache) {
        pill = _openrouterQuotaCache.isFreeTier ? 'Free Tier ($0)' : `Used $${_openrouterQuotaCache.usage.toFixed(4)}`;
        pillCls = 'usage-quota-pill amber';
        barPct = 100;
        note = t('usageOrConnected');
      } else {
        pill = s.openrouterApiKey ? t('usageOwnKey') : t('orPillOffline');
        pillCls = 'usage-quota-pill amber';
        barPct = s.openrouterApiKey ? 100 : 15;
        note = t('usageOrRefreshHint');
      }
    } else if (prov === 'openai' || prov === 'gemini') {
      title = prov === 'gemini'
        ? `Google Gemini · ${s.geminiModel || 'gemini-3-flash-preview'}`
        : `Custom API · ${s.openaiModel || 'gpt-4o-mini'}`;
      pill = t('usageOwnKey');
      pillCls = 'usage-quota-pill amber';
      barPct = 100;
      note = t('usageOwnKeyNote');
    } else {
      title = t('provCreditsTitle');
      pill = t('creditsPillOffline');
      pillCls = 'usage-quota-pill amber';
      barPct = 0;
      note = t('usageCreditsSignedOut');
    }

    card.innerHTML = `
      <div class="usage-hero-top">
        <span class="usage-hero-title">${escapeHtml(title)}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="${pillCls}">${escapeHtml(pill)}</span>
          ${showRefresh ? `<button type="button" class="btn-ghost" id="btnRefreshOrQuota" style="padding:3px 8px;font-size:12px;">${escapeHtml(t('usageRefreshBtn'))}</button>` : ''}
        </div>
      </div>
      <div class="usage-bar-track"><div class="usage-bar-fill" style="width:${barPct}%;"></div></div>
      <p class="usage-hero-note">${escapeHtml(note)}</p>
    `;
    card.querySelector('#btnRefreshOrQuota')?.addEventListener('click', async () => {
      if (state.settings.provider === 'credits') {
        await refreshCreditsBalance(false);
        return;
      }
      _openrouterQuotaCache = await fetchOpenrouterQuota(state.settings.openrouterApiKey);
      renderUsageSettingsTab();
    });
  }

  if (grid) {
    const stats = loadUsageStats();
    const totalUnits = state.handbooks.reduce((acc, h) => acc + (h.units?.length || 0), 0);
    grid.innerHTML = `
      <div class="usage-stat-tile"><strong>${stats.todayQuestions}</strong><span>${escapeHtml(t('usageStatToday'))}</span></div>
      <div class="usage-stat-tile"><strong>${stats.totalQuestions}</strong><span>${escapeHtml(t('usageStatTotal'))}</span></div>
      <div class="usage-stat-tile"><strong>${totalUnits}</strong><span>${escapeHtml(t('usageStatUnits'))}</span></div>
      <div class="usage-stat-tile"><strong>${formatCompactNum(stats.estTokens)}</strong><span>${escapeHtml(t('usageStatTokens'))}</span></div>
    `;
  }
}

function renderAppearanceSettingsTab() {
  const curTheme = document.documentElement.getAttribute('data-theme') || 'light';
  $('btnSetThemeLight')?.classList.toggle('active', curTheme !== 'dark');
  $('btnSetThemeDark')?.classList.toggle('active', curTheme === 'dark');

  const langSel = $('settingsLangSelect');
  if (langSel) {
    langSel.innerHTML = '';
    for (const item of SUPPORTED_LANGS) {
      const opt = document.createElement('option');
      opt.value = item.code;
      opt.textContent = item.label;
      langSel.appendChild(opt);
    }
    langSel.value = state.lang;
  }

  const topBtn = $('btnSettingsToggleTopics');
  if (topBtn) {
    topBtn.textContent = state.topicsHidden ? t('topicsShow').replace(/\s*▾\s*$/, '') : t('topicsHide');
  }

  const sbBtn = $('btnSettingsToggleSidebar');
  if (sbBtn) {
    const collapsed = $('appShell')?.classList.contains('sidebar-collapsed');
    sbBtn.textContent = collapsed ? t('sidebarModeRail') : t('sidebarModeFull');
  }
}

function openSettingsModal(initialTab = 'ai') {
  const s = state.settings;
  const activeProv = s.provider && s.provider !== 'demo' ? s.provider : 'credits';
  document.querySelectorAll('input[name="aiProvider"]').forEach((r) => {
    r.checked = r.value === activeProv;
  });
  const advDetails = $('advancedEnginesDetails');
  if (advDetails) {
    advDetails.open = Boolean(
      state.bridgeInfo?.available || activeProv === 'bridge' || activeProv === 'ollama'
    );
  }
  syncProviderPanels(activeProv);
  renderCreditsSettingsState();
  renderOpenrouterSettingsState();
  renderBridgeSettingsState();
  renderOllamaSettingsState();
  if ($('creditsGatewayUrl')) {
    $('creditsGatewayUrl').value = s.creditsGatewayUrl || 'https://collab.lemmapen.com';
  }
  if ($('creditsEmailInput') && s.creditsEmail) {
    $('creditsEmailInput').value = s.creditsEmail;
  }
  if ($('creditsRememberCheck')) {
    $('creditsRememberCheck').checked = s.creditsRemember !== false;
  }
  if (activeProv === 'ollama') {
    detectOllamaModels(s.ollamaBaseUrl);
  }
  if (activeProv === 'credits' && s.creditsToken && !state.creditsFreePool) {
    refreshCreditsBalance(true);
  }
  if (activeProv === 'openrouter' && s.openrouterApiKey && !_openrouterQuotaCache) {
    fetchOpenrouterQuota(s.openrouterApiKey).then((q) => {
      if (q) {
        _openrouterQuotaCache = q;
        renderUsageSettingsTab();
      }
    });
  }

  $('openrouterModel').value = s.openrouterModel || 'openrouter/free';
  $('settingsEffortSelect').value = s.effort || 'auto';
  $('bridgeModelInput').value = s.bridgeModel || '';
  $('openaiBaseUrl').value = s.openaiBaseUrl || '';
  $('openaiApiKey').value = s.openaiApiKey || '';
  $('openaiModel').value = s.openaiModel || '';
  $('geminiApiKey').value = s.geminiApiKey || '';
  $('geminiModel').value = s.geminiModel || '';
  $('ollamaBaseUrl').value = s.ollamaBaseUrl || '';
  $('ollamaModel').value = s.ollamaModel || '';

  const p = state.profile;
  if ($('profileSummary')) $('profileSummary').value = p.summary || '';
  if ($('profileFluent')) $('profileFluent').value = (p.fluent || []).join(', ');
  if ($('profileWorking')) $('profileWorking').value = (p.working || []).join(', ');
  if ($('profileUnfamiliar')) $('profileUnfamiliar').value = (p.unfamiliar || []).join(', ');

  const bound = getBoundFolderName();
  $('settingsStorageInfo').textContent = bound
    ? t('storageBoundInfo', { name: bound })
    : t('storageDefaultInfo');

  switchSettingsTab(initialTab);
  openModal('settingsModal');
}

function openProfileModal() {
  const p = state.profile;
  $('profileSummary').value = p.summary || '';
  $('profileFluent').value = (p.fluent || []).join(', ');
  $('profileWorking').value = (p.working || []).join(', ');
  $('profileUnfamiliar').value = (p.unfamiliar || []).join(', ');
  openModal('profileModal');
}

function splitTags(str) {
  return String(str || '')
    .split(/[,，、;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function handleBindFolder() {
  if (state.bridgeInfo?.available) {
    showToast(t('storageBoundInfo', { name: state.bridgeInfo.notebooksDir }));
    return;
  }
  if (!canBindLocalFolder()) {
    showToast('Use desktop Chrome / Edge or run `npx github:LemmaPen/WhyPen` for direct folder sync.', 3200);
    return;
  }
  try {
    const name = await bindLocalFolder(state.handbooks);
    showToast(t('toastBoundFolder', { name }));
    renderSidebar();
  } catch (err) {
    if (err?.name !== 'AbortError') {
      showToast(err?.message || 'Failed to bind folder');
    }
  }
}

// ===== VIEW 3: All Handbooks Bookshelf Gallery =====
function getFilteredLibraryHandbooks() {
  const q = state.libraryQuery.trim().toLowerCase();
  let items = [...state.handbooks];
  if (state.libraryFilter === 'pinned') {
    items = items.filter((h) => h.pinned);
  }
  if (q) {
    items = items.filter((h) => {
      if ((h.title || '').toLowerCase().includes(q)) return true;
      if ((h.description || '').toLowerCase().includes(q)) return true;
      return (h.units || []).some(
        (u) =>
          (u.title || '').toLowerCase().includes(q) ||
          (u.domain || '').toLowerCase().includes(q) ||
          (u.section || '').toLowerCase().includes(q)
      );
    });
  }
  items.sort((a, b) => {
    if (state.librarySort === 'units') {
      return (b.units?.length || 0) - (a.units?.length || 0);
    }
    if (state.librarySort === 'name') {
      return String(a.title || '').localeCompare(String(b.title || ''));
    }
    // Default: pinned first, then most recently updated
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
  return items;
}

function renderLibraryCardsGrid() {
  const grid = $('libraryCardsGrid');
  if (!grid) return;
  const items = getFilteredLibraryHandbooks();
  grid.innerHTML = '';

  if (!items.length) {
    grid.innerHTML = `<div class="library-empty">${escapeHtml(t('libraryEmptySearch'))}</div>`;
    return;
  }

  for (const hb of items) {
    const card = document.createElement('article');
    card.className = 'library-card' + (hb.pinned ? ' pinned' : '');
    const units = hb.units || [];
    const previewChips = units.slice(0, 3).map((u) => `<span class="library-card-chip">${escapeHtml(u.title)}</span>`).join('');

    card.innerHTML = `
      <div class="library-card-top">
        <span class="library-card-ico">${handbookIconSvg(hb, 16)}</span>
        <div class="library-card-acts">
          <button type="button" class="lib-icon-btn${hb.pinned ? ' active' : ''}" data-lib-act="pin" title="${escapeHtml(hb.pinned ? t('libraryUnpinTip') : t('libraryPinTip'))}" aria-label="${escapeHtml(hb.pinned ? t('libraryUnpinTip') : t('libraryPinTip'))}">${iconSvg('pin', 14)}</button>
          <button type="button" class="lib-icon-btn danger" data-lib-act="delete" title="${escapeHtml(t('libraryDeleteTip'))}" aria-label="${escapeHtml(t('libraryDeleteTip'))}">${iconSvg('trash', 14)}</button>
        </div>
      </div>
      <h3 class="library-card-title">${escapeHtml(hb.title)}</h3>
      <p class="library-card-desc">${escapeHtml(hb.description || t('hbDefaultDesc'))}</p>
      ${previewChips ? `<div class="library-card-chips">${previewChips}</div>` : ''}
      <div class="library-card-foot">
        <span>${escapeHtml(t('hbMetaCount', { n: units.length }))}</span>
        <span>${escapeHtml(hb.updatedAt || todayStr())}</span>
      </div>
    `;

    card.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-lib-act]')) return;
      state.view = 'handbook';
      state.activeHandbookId = hb.id;
      state.drawerOpenFor = null;
      renderAll();
    });

    card.querySelector('[data-lib-act="pin"]')?.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      hb.pinned = !hb.pinned;
      await persistHandbooks(state.handbooks);
      showToast(hb.pinned ? t('toastPinnedHb', { title: hb.title }) : t('toastUnpinnedHb', { title: hb.title }), 2000);
      renderSidebar();
      renderLibraryView();
    });

    card.querySelector('[data-lib-act="delete"]')?.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (!confirm(t('libraryConfirmDelete', { title: hb.title }))) return;
      state.handbooks = state.handbooks.filter((h) => h.id !== hb.id);
      if (state.activeHandbookId === hb.id) {
        state.activeHandbookId = state.handbooks[0]?.id || null;
      }
      await persistHandbooks(state.handbooks);
      showToast(t('toastDeletedHb', { title: hb.title }), 2400);
      renderAll();
    });

    grid.appendChild(card);
  }
}

function renderLibraryView() {
  const wrap = $('libraryContainer');
  if (!wrap) return;
  const totalBooks = state.handbooks.length;
  const totalUnits = state.handbooks.reduce((acc, h) => acc + (h.units?.length || 0), 0);
  const pinnedCount = state.handbooks.filter((h) => h.pinned).length;

  wrap.innerHTML = `
    <header class="library-header">
      <div>
        <div class="hb-kicker">${escapeHtml(t('libraryKicker'))}</div>
        <h1>${escapeHtml(t('libraryTitle'))}</h1>
        <p class="library-sub">${escapeHtml(t('librarySub', { books: totalBooks, units: totalUnits }))}</p>
      </div>
    </header>

    <div class="library-toolbar">
      <div class="library-search-wrap">
        <span class="library-search-ico">${iconSvg('search', 14)}</span>
        <input id="librarySearchInput" class="library-search-input" type="search" placeholder="${escapeHtml(t('librarySearchPh'))}" value="${escapeHtml(state.libraryQuery)}" />
      </div>
      <div class="library-filter-group">
        <div class="view-mode-seg" role="tablist">
          <button type="button" class="view-mode-btn${state.libraryFilter === 'all' ? ' active' : ''}" data-lib-filter="all">${escapeHtml(t('libraryFilterAll', { n: totalBooks }))}</button>
          <button type="button" class="view-mode-btn${state.libraryFilter === 'pinned' ? ' active' : ''}" data-lib-filter="pinned">${escapeHtml(t('libraryFilterPinned', { n: pinnedCount }))}</button>
        </div>
        <select id="librarySortSelect" class="effort-select">
          <option value="recent"${state.librarySort === 'recent' ? ' selected' : ''}>${escapeHtml(t('librarySortRecent'))}</option>
          <option value="units"${state.librarySort === 'units' ? ' selected' : ''}>${escapeHtml(t('librarySortUnits'))}</option>
          <option value="name"${state.librarySort === 'name' ? ' selected' : ''}>${escapeHtml(t('librarySortName'))}</option>
        </select>
      </div>
    </div>

    <div class="library-grid" id="libraryCardsGrid"></div>
  `;

  wrap.querySelector('#btnLibraryCreateHb')?.addEventListener('click', () => $('btnCreateHandbook')?.click());
  wrap.querySelector('#librarySearchInput')?.addEventListener('input', (ev) => {
    state.libraryQuery = ev.target.value || '';
    renderLibraryCardsGrid();
  });
  wrap.querySelectorAll('[data-lib-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libraryFilter = btn.getAttribute('data-lib-filter') || 'all';
      renderLibraryView();
    });
  });
  wrap.querySelector('#librarySortSelect')?.addEventListener('change', (ev) => {
    state.librarySort = ev.target.value || 'recent';
    renderLibraryCardsGrid();
  });

  renderLibraryCardsGrid();
}

// ===== Render Orchestrator =====
function renderCurrentView() {
  $('viewExplore').style.display = state.view === 'explore' ? '' : 'none';
  $('viewHandbook').style.display = state.view === 'handbook' ? '' : 'none';
  const libView = $('viewLibrary');
  if (libView) libView.style.display = state.view === 'library' ? '' : 'none';
  if (state.view === 'explore') renderExploreStage();
  else if (state.view === 'library') renderLibraryView();
  else renderHandbookView();
}

function renderAll() {
  renderSidebar();
  renderTopbar();
  renderCurrentView();
}

// ===== Wiring & Boot =====
function wireStaticEvents() {
  // Language switcher dropdown
  $('btnLangSwitch')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const menu = $('langDropdownMenu');
    document.querySelectorAll('.dropdown-menu.open').forEach((m) => { if (m !== menu) m.classList.remove('open'); });
    menu?.classList.toggle('open');
  });

  // Language suggestion banner actions
  $('btnLangSuggestAccept')?.addEventListener('click', () => {
    if (state.suggestedLang) {
      switchLanguage(state.suggestedLang, true);
    }
  });
  $('btnLangSuggestKeep')?.addEventListener('click', () => {
    dismissLanguageSuggestion();
    state.suggestedLang = null;
    renderLangSuggestBanner();
  });

  $('btnNavExplore')?.addEventListener('click', () => {
    state.view = 'explore';
    closeMobileSidebar();
    renderAll();
    $('askInput')?.focus();
  });

  $('brandHomeLink')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    state.view = 'explore';
    closeMobileSidebar();
    renderAll();
  });

  $('btnOpenLibraryHead')?.addEventListener('click', () => {
    state.view = 'library';
    closeMobileSidebar();
    renderAll();
  });

  $('btnToggleHbSection')?.addEventListener('click', () => {
    state.collapsedSidebarSecs.hb = !state.collapsedSidebarSecs.hb;
    saveBoolPref('whypen_sec_hb_collapsed_v1', state.collapsedSidebarSecs.hb);
    renderSidebar();
  });

  $('btnToggleRecentSection')?.addEventListener('click', () => {
    state.collapsedSidebarSecs.recent = !state.collapsedSidebarSecs.recent;
    saveBoolPref('whypen_sec_recent_collapsed_v1', state.collapsedSidebarSecs.recent);
    renderSidebar();
  });

  // Draggable sidebar width resizer (desktop)
  const resizer = $('sidebarResizer');
  const applySidebarWidth = (px) => {
    const clamped = Math.max(220, Math.min(420, Math.round(px)));
    document.documentElement.style.setProperty('--sidebar-width', `${clamped}px`);
    return clamped;
  };
  try {
    const savedW = Number(localStorage.getItem('whypen_sidebar_width_v1'));
    if (savedW >= 220 && savedW <= 420) applySidebarWidth(savedW);
  } catch {}

  resizer?.addEventListener('mousedown', (ev) => {
    if (window.innerWidth <= 820) return;
    ev.preventDefault();
    document.body.classList.add('sidebar-resizing');
    const onMove = (mEv) => {
      applySidebarWidth(mEv.clientX);
    };
    const onUp = (uEv) => {
      document.body.classList.remove('sidebar-resizing');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const finalW = applySidebarWidth(uEv.clientX);
      try { localStorage.setItem('whypen_sidebar_width_v1', String(finalW)); } catch {}
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
  resizer?.addEventListener('dblclick', () => {
    applySidebarWidth(268);
    try { localStorage.removeItem('whypen_sidebar_width_v1'); } catch {}
  });

  $('btnCreateHandbook')?.addEventListener('click', async () => {
    const title = prompt(t('promptNewHb'));
    if (!title || !title.trim()) return;
    const clean = title.trim();
    const hb = {
      id: `hb-${Date.now()}`,
      slug: slugify(clean, `hb-${Date.now()}`),
      icon: 'book',
      emoji: '',
      title: clean,
      description: t('hbDefaultDesc'),
      updatedAt: todayStr(),
      isDemoSeed: false,
      units: [],
    };
    state.handbooks.unshift(hb);
    await persistHandbooks(state.handbooks);
    state.view = 'handbook';
    state.activeHandbookId = hb.id;
    closeMobileSidebar();
    renderAll();
    showToast(t('toastCreatedHb', { title: clean }));
  });

  $('btnOpenSidebar')?.addEventListener('click', () => {
    $('sidebar').classList.add('open');
    $('sidebarBackdrop').classList.add('open');
  });
  $('btnCollapseSidebar')?.addEventListener('click', () => {
    const shell = $('appShell');
    if (shell) {
      const collapsed = shell.classList.toggle('sidebar-collapsed');
      try { localStorage.setItem('whypen_sidebar_collapsed_v1', collapsed ? '1' : '0'); } catch {}
    }
  });
  try {
    if (window.innerWidth > 820 && localStorage.getItem('whypen_sidebar_collapsed_v1') === '1') {
      $('appShell')?.classList.add('sidebar-collapsed');
    }
  } catch {}
  $('btnCloseSidebar')?.addEventListener('click', closeMobileSidebar);
  $('sidebarBackdrop')?.addEventListener('click', closeMobileSidebar);

  $('btnToggleTheme')?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  $('btnTopbarAuth')?.addEventListener('click', () => {
    openSettingsModal('ai');
    const creditsRadio = document.querySelector('input[name="aiProvider"][value="credits"]');
    if (creditsRadio) {
      creditsRadio.checked = true;
      syncProviderPanels('credits');
    }
    setTimeout(() => $('creditsEmailInput')?.focus(), 60);
  });

  $('btnOpenSettings')?.addEventListener('click', () => openSettingsModal('ai'));
  document.querySelectorAll('.settings-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchSettingsTab(btn.getAttribute('data-settings-tab') || 'ai');
    });
  });
  $('btnSetThemeLight')?.addEventListener('click', () => {
    applyTheme('light');
    renderAppearanceSettingsTab();
  });
  $('btnSetThemeDark')?.addEventListener('click', () => {
    applyTheme('dark');
    renderAppearanceSettingsTab();
  });
  $('settingsLangSelect')?.addEventListener('change', (ev) => {
    switchLanguage(ev.target.value, true);
    renderAppearanceSettingsTab();
    renderUsageSettingsTab();
  });
  $('btnSettingsToggleTopics')?.addEventListener('click', () => {
    state.topicsHidden = !state.topicsHidden;
    saveTopicsHidden(state.topicsHidden);
    renderSamplePills();
    renderAppearanceSettingsTab();
  });
  $('btnSettingsToggleSidebar')?.addEventListener('click', () => {
    const shell = $('appShell');
    if (shell) {
      const collapsed = shell.classList.toggle('sidebar-collapsed');
      try { localStorage.setItem('whypen_sidebar_collapsed_v1', collapsed ? '1' : '0'); } catch {}
      renderAppearanceSettingsTab();
    }
  });
  $('btnOpenProfile')?.addEventListener('click', openProfileModal);
  $('btnBindFolder')?.addEventListener('click', handleBindFolder);
  $('btnSettingsBindFolder')?.addEventListener('click', handleBindFolder);
  $('btnCheckUpdates')?.addEventListener('click', () => applyDetectedUpdate());
  $('btnSidebarUpdate')?.addEventListener('click', () => applyDetectedUpdate());

  $('btnResetDemoData')?.addEventListener('click', async () => {
    if (!confirm(t('confirmResetDemo'))) return;
    state.handbooks = await resetDemoHandbooks(state.lang);
    state.activeHandbookId = state.handbooks[0]?.id || null;
    closeModal('settingsModal');
    renderAll();
    showToast(t('toastResetDemo'));
  });

  $('btnTopicsShuffle')?.addEventListener('click', () => {
    const pool = getCombinedTopicPool();
    const total = pool.length;
    if (total > 3) {
      state.topicOffset = (state.topicOffset + 3) % total;
      renderSamplePills();
    }
  });
  $('btnTopicsToggle')?.addEventListener('click', () => {
    state.topicsHidden = !state.topicsHidden;
    saveTopicsHidden(state.topicsHidden);
    renderSamplePills();
  });
  $('btnToggleRecentArchive')?.addEventListener('click', () => {
    state.recentFilter = state.recentFilter === 'archived' ? 'active' : 'archived';
    renderSidebar();
  });

  $('askForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    runExplore($('askInput').value);
  });
  $('askInput')?.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
      ev.preventDefault();
      runExplore($('askInput').value);
    }
  });

  document.querySelectorAll('input[name="aiProvider"]').forEach((r) => {
    r.addEventListener('change', async () => {
      syncProviderPanels(r.value);
      if (r.value === 'ollama') detectOllamaModels();
      if (r.value === 'bridge' && !state.bridgeInfo?.available) {
        state.bridgeInfo = await detectLocalBridge();
        renderBridgeSettingsState();
        renderSidebar();
      }
    });
  });

  $('btnOllamaDetect')?.addEventListener('click', () => detectOllamaModels());
  $('ollamaModelSelect')?.addEventListener('change', (ev) => {
    if (ev.target.value && $('ollamaModel')) {
      $('ollamaModel').value = ev.target.value;
    }
  });
  document.querySelectorAll('[data-ollama-model]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-ollama-model') || '';
      if ($('ollamaModel')) $('ollamaModel').value = m;
    });
  });

  document.querySelectorAll('[data-preset-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('openaiBaseUrl').value = btn.getAttribute('data-preset-url') || '';
      $('openaiModel').value = btn.getAttribute('data-preset-model') || '';
    });
  });

  document.querySelectorAll('[data-or-model]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('openrouterModel').value = btn.getAttribute('data-or-model') || 'openrouter/free';
    });
  });

  $('btnCreditsSendCode')?.addEventListener('click', async () => {
    const email = $('creditsEmailInput')?.value.trim();
    if (!email) {
      $('creditsEmailInput')?.focus();
      return;
    }
    const btn = $('btnCreditsSendCode');
    if (btn) btn.disabled = true;
    try {
      const gw = getCreditsGatewayBase();
      state.settings = saveSettings({ ...state.settings, creditsGatewayUrl: gw });
      const res = await fetch(`${gw}/api/auth/request-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      if ($('creditsCodeRow')) $('creditsCodeRow').style.display = '';
      if (data.devCode && $('creditsCodeInput')) {
        $('creditsCodeInput').value = data.devCode;
        showToast(t('toastCreditsDevCode', { code: data.devCode }), 4200);
      } else {
        showToast(t('toastCreditsCodeSent'), 3200);
      }
      $('creditsCodeInput')?.focus();
    } catch (err) {
      showToast(err?.message || 'Failed to send verification code', 3800);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  $('btnCreditsVerifyCode')?.addEventListener('click', async () => {
    const email = $('creditsEmailInput')?.value.trim();
    const code = $('creditsCodeInput')?.value.trim();
    if (!email || !code) return;
    const remember = $('creditsRememberCheck') ? $('creditsRememberCheck').checked : true;
    const btn = $('btnCreditsVerifyCode');
    if (btn) btn.disabled = true;
    try {
      const gw = getCreditsGatewayBase();
      const res = await fetch(`${gw}/api/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code, kind: 'web', deviceName: 'WhyPen', app: 'whypen' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) throw new Error(data?.error || `HTTP ${res.status}`);
      state.settings = saveSettings({
        ...state.settings,
        provider: 'credits',
        creditsGatewayUrl: gw,
        creditsToken: data.token,
        creditsEmail: data.account?.email || data.user?.email || email,
        creditsRemember: remember,
      });
      if ($('creditsCodeRow')) $('creditsCodeRow').style.display = 'none';
      await refreshCreditsBalance(true);
      renderCreditsSettingsState();
      renderUsageSettingsTab();
      renderSidebar();
      showToast(t('toastCreditsSignedIn'), 3000);
    } catch (err) {
      showToast(err?.message || 'Verification failed', 3800);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  $('btnCreditsRefresh')?.addEventListener('click', () => refreshCreditsBalance(false));
  $('btnCreditsGoTopup')?.addEventListener('click', () => switchSettingsTab('usage'));
  $('btnCreditsLogout')?.addEventListener('click', () => {
    state.settings = saveSettings({
      ...state.settings,
      creditsToken: '',
      creditsBalance: null,
    });
    renderCreditsSettingsState();
    renderUsageSettingsTab();
    renderSidebar();
    showToast(t('toastCreditsSignedOut'), 2400);
  });

  document.querySelectorAll('[data-buy-pack]').forEach((btn) => {
    btn.addEventListener('click', () => {
      startCreditPackCheckout(btn.getAttribute('data-buy-pack') || 'starter');
    });
  });

  window.addEventListener('whypen:credits-updated', (ev) => {
    const bal = ev?.detail?.balanceAfter;
    const fp = ev?.detail?.freePool;
    if (fp) state.creditsFreePool = fp;
    if (bal != null && Number.isFinite(Number(bal))) {
      state.settings = saveSettings({ ...state.settings, creditsBalance: Number(bal) });
    }
    renderSidebar();
    renderCreditsSettingsState();
    renderUsageSettingsTab();
  });

  $('btnOpenrouterLogin')?.addEventListener('click', async () => {
    try {
      // Save currently selected model before redirecting
      const modelVal = $('openrouterModel')?.value.trim() || 'openrouter/free';
      state.settings = saveSettings({ ...state.settings, openrouterModel: modelVal });
      await startOpenRouterOAuth();
    } catch (err) {
      showToast(err?.message || 'OpenRouter OAuth failed', 3600);
    }
  });

  $('btnOpenrouterLogout')?.addEventListener('click', () => {
    state.settings = saveSettings({ ...state.settings, openrouterApiKey: '' });
    renderOpenrouterSettingsState();
    renderSidebar();
    showToast(t('toastOrDisconnected'));
  });

  $('btnBridgeRedetect')?.addEventListener('click', async () => {
    const btn = $('btnBridgeRedetect');
    if (btn) {
      btn.disabled = true;
      btn.textContent = t('bridgeConnectingBtn');
    }
    try {
      state.bridgeInfo = await detectLocalBridge({ manual: true });
      renderBridgeSettingsState();
      if (state.bridgeInfo?.available) {
        const clis = state.bridgeInfo.clis || [];
        const hint = $('bridgeDetectHint');
        const names = clis.map((c) => c.label).join(' / ');
        if (hint && names) hint.textContent = names;
        if (clis.length > 0) {
          // Auto-select & save Local CLI provider in 1 click!
          const bridgeRadio = document.querySelector('input[name="aiProvider"][value="bridge"]');
          if (bridgeRadio) bridgeRadio.checked = true;
          state.settings = saveSettings({
            ...state.settings,
            provider: 'bridge',
            bridgeCli: $('bridgeCliSelect')?.value || 'auto',
          });
          renderSidebar();
          showToast(t('toastBridgeFound', { clis: names }), 3200);
        } else {
          renderSidebar();
          showToast(t('toastBridgeNoCli'), 3800);
        }
      } else {
        renderSidebar();
        showToast(t('toastBridgeMissing'), 3800);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = t('bridgeRedetectBtn');
      }
    }
  });

  $('askEffortSelect')?.addEventListener('change', (ev) => {
    state.settings = saveSettings({ ...state.settings, effort: ev.target.value || 'auto' });
    syncEffortControls();
  });

  $('btnConfirmOrganize')?.addEventListener('click', applyPendingOrganize);

  // Export & Merge Studio wiring
  $('exportAddHbSelect')?.addEventListener('change', (ev) => {
    const hbId = ev.target.value;
    ev.target.value = '';
    if (!hbId || !state.exportStudio) return;
    const other = state.handbooks.find((h) => h.id === hbId);
    if (!other) return;
    const existingKeys = new Set(state.exportStudio.items.map((x) => x.key));
    let added = 0;
    for (const u of other.units || []) {
      const k = `${other.id}::${u.id}`;
      if (existingKeys.has(k)) continue;
      // Prefix handbook title into section path when merging across different handbooks so hierarchy stays crystal clear
      const mergedUnit = structuredClone(u);
      const sec = String(mergedUnit.section || '').trim();
      mergedUnit.section = sec ? `${other.title} / ${sec}` : other.title;
      state.exportStudio.items.push({
        key: k,
        checked: true,
        handbookId: other.id,
        handbookTitle: other.title,
        unit: mergedUnit,
      });
      added++;
    }
    if (added > 0) renderExportStudioList();
  });
  $('btnStudioExportHtml')?.addEventListener('click', () => runStudioExport('html'));
  $('btnStudioExportMd')?.addEventListener('click', () => runStudioExport('md'));
  $('btnStudioExportPdf')?.addEventListener('click', () => runStudioExport('pdf'));

  $('btnSaveSettings')?.addEventListener('click', () => {
    const chosen = document.querySelector('input[name="aiProvider"]:checked')?.value || 'credits';
    state.settings = saveSettings({
      ...state.settings,
      provider: chosen,
      effort: $('settingsEffortSelect')?.value || state.settings.effort || 'auto',
      creditsGatewayUrl: $('creditsGatewayUrl')?.value.trim() || state.settings.creditsGatewayUrl || 'https://collab.lemmapen.com',
      openrouterModel: $('openrouterModel').value.trim() || 'openrouter/free',
      bridgeCli: $('bridgeCliSelect').value || 'auto',
      bridgeModel: $('bridgeModelInput').value.trim(),
      openaiBaseUrl: $('openaiBaseUrl').value.trim(),
      openaiApiKey: $('openaiApiKey').value.trim(),
      openaiModel: $('openaiModel').value.trim(),
      geminiApiKey: $('geminiApiKey').value.trim(),
      geminiModel: $('geminiModel').value.trim(),
      ollamaBaseUrl: $('ollamaBaseUrl').value.trim(),
      ollamaModel: $('ollamaModel').value.trim(),
    });
    if ($('profileSummary')) {
      state.profile = {
        summary: $('profileSummary').value.trim(),
        fluent: splitTags($('profileFluent')?.value),
        working: splitTags($('profileWorking')?.value),
        unfamiliar: splitTags($('profileUnfamiliar')?.value),
      };
      saveProfile(state.profile);
    }
    closeModal('settingsModal');
    syncEffortControls();
    renderSidebar();
    showToast(t('toastSavedSettings'));
  });

  $('btnSaveProfile')?.addEventListener('click', () => {
    state.profile = {
      summary: $('profileSummary').value.trim(),
      fluent: splitTags($('profileFluent').value),
      working: splitTags($('profileWorking').value),
      unfamiliar: splitTags($('profileUnfamiliar').value),
    };
    saveProfile(state.profile);
    closeModal('profileModal');
    showToast(t('toastSavedProfile'));
  });

  $('saveUnitHandbook')?.addEventListener('change', (ev) => {
    $('saveUnitNewHandbook').style.display = ev.target.value === '__NEW__' ? '' : 'none';
  });
  $('btnConfirmSaveUnit')?.addEventListener('click', confirmSaveUnit);

  $('btnDownloadShareCard')?.addEventListener('click', () => {
    downloadCanvasPng($('shareCardCanvas'), state.shareCardFilename);
    showToast(t('toastExportPng'));
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (ev) => {
      if (ev.target === bg) closeModal(bg.id);
    });
  });

  document.addEventListener('click', () => {
    document.querySelectorAll('.dropdown-menu.open').forEach((m) => m.classList.remove('open'));
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.open').forEach((m) => closeModal(m.id));
    } else if (ev.altKey && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && state.view === 'handbook' && state.hbViewMode === 'page') {
      const hb = getActiveHandbook();
      const units = hb?.units || [];
      if (units.length < 2) return;
      const idx = Math.max(0, units.findIndex((u) => u.id === state.activeUnitIdByHb[hb.id]));
      const nextIdx = ev.key === 'ArrowLeft' ? idx - 1 : idx + 1;
      if (nextIdx >= 0 && nextIdx < units.length) {
        ev.preventDefault();
        state.activeUnitIdByHb[hb.id] = units[nextIdx].id;
        renderHandbookView();
        $('canvasScroll')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  });
}

async function boot() {
  state.lang = getCurrentLang();
  state.suggestedLang = getSuggestedLang();

  applyTheme(loadTheme());
  applyStaticTranslations();
  renderLangDropdown();
  renderLangSuggestBanner();
  wireStaticEvents();
  renderSamplePills();

  // Clean transient query params (?credits_paid=1, ?_upd=...)
  if (typeof URLSearchParams !== 'undefined') {
    const qp = new URLSearchParams(location.search);
    let urlChanged = false;
    if (qp.has('_upd')) {
      qp.delete('_upd');
      urlChanged = true;
    }
    if (qp.get('credits_paid') === '1' && state.settings.creditsToken) {
      qp.delete('credits_paid');
      urlChanged = true;
      showToast(t('toastCreditsPaid'), 3200);
      refreshCreditsBalance(true);
    }
    if (urlChanged) {
      const cleanUrl = `${location.pathname}${qp.toString() ? `?${qp.toString()}` : ''}${location.hash}`;
      history.replaceState(null, '', cleanUrl);
    }
  }

  // Complete OpenRouter OAuth PKCE callback if returning from openrouter.ai/auth
  const orCallback = await handleOpenRouterOAuthCallback();
  if (orCallback) {
    if (orCallback.ok && orCallback.key) {
      state.settings = saveSettings({
        ...state.settings,
        provider: 'openrouter',
        openrouterApiKey: orCallback.key,
        openrouterModel: state.settings.openrouterModel || 'openrouter/free',
      });
      setTimeout(() => showToast(t('toastOrConnected'), 3000), 250);
    } else if (orCallback.error) {
      setTimeout(() => showToast(orCallback.error, 4200), 250);
    }
  }

  state.bridgeInfo = await detectLocalBridge();
  if (state.bridgeInfo?.available) {
    const hint = $('bridgeDetectHint');
    if (hint) {
      const names = (state.bridgeInfo.clis || []).map((c) => c.label).join(' / ');
      if (names) hint.textContent = names;
    }
    if (
      state.settings.provider === 'credits' &&
      !state.settings.creditsToken &&
      (state.bridgeInfo.clis || []).length > 0
    ) {
      state.settings = saveSettings({ ...state.settings, provider: 'bridge' });
    }
  }

  state.handbooks = await loadHandbooks(state.lang);
  state.activeHandbookId = state.handbooks[0]?.id || null;
  renderAll();
  // Quietly sync live Credits balance + daily free pool on startup if signed in
  if (state.settings.creditsToken) {
    refreshCreditsBalance(true);
  }
  // Quietly load live trending news/topics in the background without blocking initial render
  refreshLiveTrendingTopics(state.lang);
  // Quietly check for a newer release in the background (both web & local bridge)
  setTimeout(() => checkForUpdates({ silent: true }), 2200);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - state.update.lastCheckedAt > 30 * 60 * 1000) {
      checkForUpdates({ silent: true });
    }
  });
}

boot();
