#!/usr/bin/env node
/**
 * WhyPen Automated Real-Browser UI & Regression Test Suite
 *
 * Launches an isolated WhyPen local server on a temporary port + temp notebooks dir,
 * drives Microsoft Edge / Chrome via Playwright, and checks:
 *   1. Zero console / page / HTTP errors across all flows
 *   2. Multi-language default-English + browser-language recommendation banner + 6-lang switch
 *   3. Explore -> Effort routing -> Default-open follow-up drawer -> Suggested questions -> Stay-on-explore save
 *   4. Honest "My Thought" (hidden unless written by user)
 *   5. Multi-level tree, 3 handbook views (Page / Cards / Continuous), paging, inline edit, AI Organize & Undo, Gap Check
 *   6. Export & Merge Studio (cross-handbook merge, reorder, options) + Share Card PNG canvas check
 *   7. Layout geometry hygiene (zero horizontal overflow, zero topbar button overlap, modal containment)
 *      across Desktop (1440x900), Tablet (900x720), and Mobile (390x844), plus Dark Mode.
 *
 * Usage:
 *   node tests/ui_test_suite.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SHOTS_DIR = path.join(__dirname, '.ui-shots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_CORE_PATH) {
    candidates.push(pathToFileURL(path.resolve(process.env.PLAYWRIGHT_CORE_PATH)).href);
  }
  const dApp = 'D:/Application/playwright-tools/node_modules/playwright-core/index.mjs';
  if (fs.existsSync(dApp)) candidates.push(pathToFileURL(dApp).href);
  for (const href of candidates) {
    try {
      return await import(href);
    } catch {}
  }
  return await import('playwright-core');
}

function startIsolatedServer(port, tempDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(ROOT, 'bridge', 'server.mjs'), '--port', String(port), '--dir', tempDir, '--no-open'],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, WHYPEN_OFFLINE_TEST: '1' },
      }
    );
    let out = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Server start timeout. Output:\n${out}`));
    }, 10_000);
    child.stdout.on('data', (chunk) => {
      out += chunk.toString('utf8');
      if (out.includes(`http://127.0.0.1:${port}`)) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`Server exited with code ${code}: ${out}`));
    });
  });
}

async function auditLayoutGeometry(page, label) {
  const issues = await page.evaluate(() => {
    const problems = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // 1. Horizontal overflow check
    const docSw = document.documentElement.scrollWidth;
    if (docSw > vw + 2) {
      problems.push(`Horizontal overflow: scrollWidth=${docSw} > innerWidth=${vw}`);
    }

    // 2. Topbar visible interactive elements overlap / off-screen check
    const topbar = document.querySelector('.topbar');
    if (topbar) {
      const tbRect = topbar.getBoundingClientRect();
      const btns = [...topbar.querySelectorAll('button')].filter((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0 && !el.closest('.dropdown-menu');
      });
      for (let i = 0; i < btns.length; i++) {
        const a = btns[i].getBoundingClientRect();
        if (a.right > vw + 2) {
          problems.push(`Topbar button "${btns[i].textContent.trim()}" clips right edge (${Math.round(a.right)} > ${vw})`);
        }
        if (a.bottom > tbRect.bottom + 6) {
          problems.push(`Topbar button "${btns[i].textContent.trim()}" overflows topbar height`);
        }
        for (let j = i + 1; j < btns.length; j++) {
          const b = btns[j].getBoundingClientRect();
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 2 && overlapY > 2) {
            problems.push(`Topbar overlap between "${btns[i].textContent.trim()}" and "${btns[j].textContent.trim()}"`);
          }
        }
      }
    }

    // 3. Pager buttons overlap check (if visible)
    const pager = document.querySelector('.pager-bar');
    if (pager && getComputedStyle(pager).display !== 'none') {
      const pRect = pager.getBoundingClientRect();
      const children = [...pager.children].filter((el) => el.getBoundingClientRect().width > 0);
      for (const ch of children) {
        const r = ch.getBoundingClientRect();
        if (r.right > pRect.right + 2) {
          problems.push(`Pager child "${ch.textContent.trim()}" overflows pager right edge`);
        }
      }
      for (let i = 0; i < children.length; i++) {
        for (let j = i + 1; j < children.length; j++) {
          const a = children[i].getBoundingClientRect();
          const b = children[j].getBoundingClientRect();
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) {
            problems.push(`Pager overlap between "${children[i].textContent.trim()}" and "${children[j].textContent.trim()}"`);
          }
        }
      }
    }

    // 4. Open modal containment check
    const openModal = document.querySelector('.modal-backdrop.open .modal-card');
    if (openModal) {
      const mr = openModal.getBoundingClientRect();
      if (mr.left < -1 || mr.right > vw + 1 || mr.top < -1 || mr.bottom > vh + 1) {
        problems.push(`Open modal exceeds viewport (${Math.round(mr.width)}x${Math.round(mr.height)} in ${vw}x${vh})`);
      }
    }

    // 5. Raw i18n placeholder leakage check
    const visibleText = document.body.innerText || '';
    const badTokens = visibleText.match(/\{(n|cur|total|title|hb|unit|q|cli|dir|mode|level|label|date|domain|name)\}/g);
    if (badTokens) {
      problems.push(`Uninterpolated i18n placeholder found: ${[...new Set(badTokens)].join(', ')}`);
    }

    return problems;
  });
  return { label, issues };
}

const results = [];
function record(name, passed, detail = '') {
  results.push({ name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`  [${icon}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const port = Number(process.env.WHYPEN_TEST_PORT) || (3988 + Math.floor(Math.random() * 400));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whypen-ui-test-'));
  let serverProc = null;
  let browser = null;

  console.log(`\nWhyPen UI Test Suite`);
  console.log(`Server: http://127.0.0.1:${port} | Temp notebooks: ${tempDir}\n`);

  try {
    serverProc = await startIsolatedServer(port, tempDir);
    const pw = await loadPlaywright();
    browser = await pw.chromium.launch({ channel: 'msedge', headless: true });

    // Create a fresh browser context simulating a French user (to test English default + native-language suggestion banner)
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'fr-FR',
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedResponses = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon')) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    // Block external network calls inside browser (only allow localhost + deterministic mocked AI Credits API)
    await page.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith('https://collab.lemmapen.com/api/ai/complete')) {
        let body = {};
        try { body = route.request().postDataJSON() || {}; } catch {}
        const sys = String(body.systemPrompt || '');
        let text = '';
        if (sys.includes('handbook structure architect')) {
          const idMatches = [...String(body.userPrompt || '').matchAll(/- id: "([^"]+)"/g)].map((m) => m[1]);
          text = JSON.stringify({
            summary: 'Organized into two clear hierarchical chapters.',
            chapters: [
              { title: 'Part I: Foundations / Heat & Surface', reason: 'Core physics first', unitIds: idMatches.slice(0, Math.max(1, idMatches.length - 1)) },
              ...(idMatches.length > 1 ? [{ title: 'Part II: Transfer / Everyday Practice', reason: 'Applied synthesis', unitIds: idMatches.slice(idMatches.length - 1) }] : []),
            ],
          });
        } else if (sys.includes('inline thinking partner')) {
          text = 'Controlling the single governing variable flips the outcome immediately without relying on guesswork.';
        } else {
          text = JSON.stringify({
            directAnswer: 'Viral restaurants collapse when **novelty signaling** drives initial queues faster than repeat-visit unit economics can sustain.',
            suggestedHandbookTitle: 'Mental Models of Society',
            suggestedSection: 'Markets & Incentives',
            relatedHandbookId: 'hb-society',
            relatedUnitId: 'u-symbol-consumption',
            relatedReason: 'Both phenomena are governed by symbolic status signals outpacing functional repeat utility.',
            lenses: [
              {
                id: 'lens-1',
                domain: 'Behavioral Economics',
                title: 'Novelty Spikes vs Repeat-Visit Equilibrium',
                teaser: 'Why social proof fills the opening month yet cannot pay year-two rent.',
                body: 'Early queues are fueled by curiosity and social signaling. Once the first wave posts photos, survival depends strictly on repeat-visit value.',
                takeaway: 'Separate first-trial hype from repeat-purchase retention.',
                followUps: [
                  'How do classic neighborhood spots beat viral chains over 5 years?',
                  'What breaks this dynamic in luxury fashion?',
                ],
              },
              {
                id: 'lens-2',
                domain: 'Unit Economics',
                title: 'Fixed Rent Locked In at Peak Hype',
                teaser: 'Signing peak-traffic leases turns a normal cooldown into insolvency.',
                body: 'Expanding locations or signing prime leases during an abnormal demand spike locks in high fixed costs right before demand normalizes.',
                takeaway: 'Never commit fixed overhead to peak transient demand.',
                followUps: ['How can a founder test baseline demand before scaling?'],
              },
            ],
          });
        }
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, text, creditsUsed: 12, balanceAfter: 2988, modelUsed: 'gemini-3-flash-preview' }),
        });
      } else if (u.startsWith('https://collab.lemmapen.com/api/credits/me')) {
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, user: { email: 'test@example.com', balanceCredits: 3000 }, freePool: { enabled: true, userRemaining: 3, userLimit: 3, globalRemaining: 90, globalLimit: 90 }, orders: [], ledger: [] }),
        });
      } else if (u.startsWith(`http://127.0.0.1:${port}`) || u.startsWith('data:') || u.startsWith('blob:')) {
        route.continue();
      } else {
        route.abort();
      }
    });

    // ----- 1. Initial Load: English default + Browser-language suggestion banner -----
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);

    const initLang = await page.evaluate(() => document.documentElement.lang);
    const bannerVisible = await page.isVisible('#langSuggestBanner');
    const bannerText = await page.textContent('#langSuggestText');
    record(
      'Default English + browser-language recommendation banner (French)',
      initLang === 'en' && bannerVisible && bannerText.toLowerCase().includes('français'),
      `lang=${initLang}, banner="${bannerText?.trim()}"`
    );

    const geoDesktopExplore = await auditLayoutGeometry(page, 'Desktop 1440x900 Explore (EN)');
    record(geoDesktopExplore.label, geoDesktopExplore.issues.length === 0, geoDesktopExplore.issues.join('; '));
    await page.screenshot({ path: path.join(SHOTS_DIR, '01-explore-en-banner.png') });

    // ----- 2. Accept French language suggestion, then switch back to English for main E2E flow -----
    await page.click('#btnLangSuggestAccept');
    await page.waitForTimeout(250);
    const frLang = await page.evaluate(() => document.documentElement.lang);
    const bannerAfter = await page.isVisible('#langSuggestBanner');
    record(
      'Accept suggestion switches UI to browser preferred language (French)',
      frLang === 'fr' && !bannerAfter,
      `lang=${frLang}`
    );

    // Switch back to English via topbar language menu
    await page.click('#btnLangSwitch');
    await page.click('.lang-menu-item:has-text("English")');
    await page.waitForTimeout(200);
    const enLang = await page.evaluate(() => document.documentElement.lang);
    const hbFirstTitle = await page.textContent('.handbook-nav-item .hb-title');
    record(
      'Topbar language switch restores English UI & sample handbooks',
      enLang === 'en' && Boolean(hbFirstTitle?.trim()),
      `lang=${enLang}, firstHb="${hbFirstTitle?.trim()}"`
    );

    // Switch to Demo Mode in Settings for deterministic instant UI testing + verify all 4 Settings tabs
    await page.click('#btnOpenSettings');
    await page.waitForSelector('#settingsModal.open');
    const geoSettings = await auditLayoutGeometry(page, 'Settings Modal Containment');
    record(geoSettings.label, geoSettings.issues.length === 0, geoSettings.issues.join('; '));
    await page.click('[data-settings-tab="usage"]');
    const usageVisible = await page.isVisible('#usageQuotaCard');
    await page.click('[data-settings-tab="profile"]');
    const profileVisible = await page.isVisible('#profileSummary');
    await page.click('[data-settings-tab="appearance"]');
    const appVisible = await page.isVisible('#btnSetThemeDark');
    await page.click('[data-settings-tab="workspace"]');
    const wsVisible = await page.isVisible('#btnSettingsBindFolder');
    record('Two-pane Settings tabs (AI / Usage / Profile / Appearance / Workspace) switch cleanly', usageVisible && profileVisible && appVisible && wsVisible);
    await page.click('[data-settings-tab="ai"]');
    await page.click('input[name="aiProvider"][value="credits"] >> xpath=..');
    await page.click('#btnSaveSettings');
    await page.waitForTimeout(150);

    // ----- 3. Fixed Shuffle Button + Topics Toggle + Explore -> Effort Badge -> Default-open Drawer -----
    const pillsBefore = await page.$$eval('.sample-pill', (els) => els.map((e) => e.textContent.trim()));
    const shufBoxBefore = await page.locator('#btnTopicsShuffle').boundingBox();
    if (shufBoxBefore) {
      await page.click('#btnTopicsShuffle');
      await page.waitForTimeout(120);
      const pillsAfter = await page.$$eval('.sample-pill', (els) => els.map((e) => e.textContent.trim()));
      const shufBoxAfter = await page.locator('#btnTopicsShuffle').boundingBox();
      const stayedFixed =
        shufBoxAfter &&
        Math.abs(shufBoxBefore.x - shufBoxAfter.x) <= 1 &&
        Math.abs(shufBoxBefore.y - shufBoxAfter.y) <= 1;
      record(
        'Shuffle button stays fixed in place & rotates topics cleanly',
        stayedFixed && pillsAfter.length > 0 && JSON.stringify(pillsBefore) !== JSON.stringify(pillsAfter),
        `pos=(${Math.round(shufBoxBefore.x)},${Math.round(shufBoxBefore.y)})->(${Math.round(shufBoxAfter?.x || 0)},${Math.round(shufBoxAfter?.y || 0)})`
      );
    }

    // Toggle Topics Panel Hide -> Show
    await page.click('#btnTopicsToggle');
    await page.waitForTimeout(100);
    const collapsedOk = await page.evaluate(() => document.getElementById('topicsPanel')?.classList.contains('collapsed'));
    await page.click('#btnTopicsToggle');
    await page.waitForTimeout(100);
    const expandedOk = await page.evaluate(() => !document.getElementById('topicsPanel')?.classList.contains('collapsed'));
    record('Trending topics panel hides and expands on demand', Boolean(collapsedOk && expandedOk));

    // Desktop Sidebar Collapse to slim icon rail -> Expand
    await page.click('#btnCollapseSidebar');
    await page.waitForTimeout(220);
    const railBox = await page.locator('#sidebar').boundingBox();
    const sbCollapsed = await page.evaluate(() => document.getElementById('appShell')?.classList.contains('sidebar-collapsed'));
    const toggleStillVisible = await page.isVisible('#btnCollapseSidebar');
    await page.click('#btnCollapseSidebar');
    await page.waitForTimeout(220);
    const sbExpanded = await page.evaluate(() => !document.getElementById('appShell')?.classList.contains('sidebar-collapsed'));
    record(
      'Desktop sidebar collapses to slim icon rail and expands smoothly',
      Boolean(sbCollapsed && toggleStillVisible && railBox && railBox.width >= 48 && railBox.width <= 64 && sbExpanded),
      `railWidth=${Math.round(railBox?.width || 0)}px`
    );

    // Collapsible Sidebar Section (My Handbooks)
    await page.click('#btnToggleHbSection');
    await page.waitForTimeout(80);
    const hbSecHidden = !(await page.isVisible('#handbookList'));
    await page.click('#btnToggleHbSection');
    await page.waitForTimeout(80);
    const hbSecVisible = await page.isVisible('#handbookList');
    record('Sidebar Handbooks section collapses and expands cleanly', Boolean(hbSecHidden && hbSecVisible));

    // Draggable Sidebar Resize + Double-Click Reset
    const sbBeforeBox = await page.locator('#sidebar').boundingBox();
    const resizerBox = await page.locator('#sidebarResizer').boundingBox();
    if (sbBeforeBox && resizerBox) {
      await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y + 120);
      await page.mouse.down();
      await page.mouse.move(340, resizerBox.y + 120);
      await page.mouse.up();
      await page.waitForTimeout(100);
      const sbResizedBox = await page.locator('#sidebar').boundingBox();
      await page.dblclick('#sidebarResizer');
      await page.waitForTimeout(220);
      const sbResetBox = await page.locator('#sidebar').boundingBox();
      record(
        'Sidebar resizer drags width smoothly and double-click resets',
        Boolean(sbResizedBox && sbResizedBox.width >= 325 && sbResetBox && Math.abs(sbResetBox.width - 268) <= 4),
        `${Math.round(sbBeforeBox.width)}px -> ${Math.round(sbResizedBox?.width || 0)}px -> ${Math.round(sbResetBox?.width || 0)}px`
      );
    }

    // All Handbooks Bookshelf Gallery View (Pin + Search + Geometry)
    await page.click('#btnOpenLibraryHead');
    await page.waitForSelector('#viewLibrary .library-card');
    const geoLibrary = await auditLayoutGeometry(page, 'Desktop 1440x900 All Handbooks Bookshelf');
    record(geoLibrary.label, geoLibrary.issues.length === 0, geoLibrary.issues.join('; '));
    const targetPinTitle = (await page.textContent('.library-card >> nth=1 >> .library-card-title'))?.trim();
    await page.click('.library-card >> nth=1 >> [data-lib-act="pin"]');
    await page.waitForTimeout(120);
    const pinnedFirstTitle = (await page.textContent('.handbook-nav-item >> nth=0 >> .hb-title'))?.trim();
    const hasPinDot = await page.isVisible('.handbook-nav-item >> nth=0 >> .hb-pin-dot');
    await page.fill('#librarySearchInput', 'Cooking');
    await page.waitForTimeout(100);
    const filteredLibCount = await page.locator('#libraryCardsGrid .library-card').count();
    await page.fill('#librarySearchInput', '');
    await page.screenshot({ path: path.join(SHOTS_DIR, '06-bookshelf-library.png') });
    record(
      'Bookshelf view pins handbook to top of sidebar and filters by search',
      Boolean(targetPinTitle && pinnedFirstTitle === targetPinTitle && hasPinDot && filteredLibCount === 1),
      `pinnedFirst="${pinnedFirstTitle}", pinDot=${hasPinDot}, filtered=${filteredLibCount}`
    );
    await page.click('#btnNavExplore');
    await page.waitForTimeout(100);

    // Verify Demo Mode card is completely removed and configure mocked Credits session for live E2E exploration flow
    const demoCardCount = await page.locator('input[name="aiProvider"][value="demo"]').count();
    record('Demo Mode completely removed from AI Engine settings', demoCardCount === 0, `demoCards=${demoCardCount}`);

    await page.evaluate(() => {
      const cur = JSON.parse(localStorage.getItem('whypen_settings_v1') || '{}');
      localStorage.setItem('whypen_settings_v1', JSON.stringify({
        ...cur,
        provider: 'credits',
        creditsToken: 'test-session-token',
        creditsEmail: 'test@example.com',
        creditsBalance: 3000,
      }));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(150);

    await page.fill('#askInput', 'Why do viral restaurants have huge lines yet often close within a year?');
    await page.click('#btnAskSubmit');
    await page.waitForSelector('.direct-answer-card');

    const effortText = await page.textContent('.effort-badge');
    const recallVisible = await page.isVisible('.recall-banner');
    record(
      'Auto effort routing + cross-question recall banner',
      Boolean(effortText && /Deep/i.test(effortText)) && recallVisible,
      `effort="${effortText?.trim()}", recall=${recallVisible}`
    );

    // Unfold first lens -> inline drawer MUST be open by default with suggested follow-up pills
    await page.click('.lens-card-btn >> nth=0');
    await page.waitForSelector('.principle-block .inline-drawer');
    const suggestCount = await page.locator('.followup-q-pill').count();
    record(
      'Unfolding lens opens follow-up drawer by default with suggested questions',
      suggestCount >= 2,
      `suggestedQuestions=${suggestCount}`
    );

    await page.screenshot({ path: path.join(SHOTS_DIR, '02-explore-unfolded-drawer.png') });

    // Click first suggested follow-up question
    await page.click('.followup-q-pill >> nth=0');
    await page.waitForSelector('.drawer-msg.assistant');
    const replyCount = await page.locator('.drawer-msg.assistant').count();
    record('Clicking suggested follow-up sends query and renders reply', replyCount >= 1);

    // Save principle to handbook (leave My Thought empty!) -> MUST stay on Explore page!
    await page.click('.principle-block [data-act="save-unit"]');
    await page.waitForSelector('#saveUnitModal.open');
    await page.fill('#saveUnitThought', '');
    await page.click('#btnConfirmSaveUnit');
    await page.waitForTimeout(200);

    const stayedOnExplore = await page.isVisible('#viewExplore');
    const savedPillVisible = await page.isVisible('.saved-lens-pill');
    record(
      'Saving to handbook stays on Explore view & marks card saved',
      stayedOnExplore && savedPillVisible,
      `exploreVisible=${stayedOnExplore}, savedPill=${savedPillVisible}`
    );

    // ----- 4. Jump to Handbook -> Honest My Thought + Multi-level Tree + Paging + 3 Views -----
    await page.click('.saved-lens-pill .saved-lens-jump');
    await page.waitForSelector('#viewHandbook');
    await page.waitForTimeout(200);

    // Test Recent Conversation Archive & Delete from sidebar
    const recentBefore = await page.locator('#recentQuestionsList .recent-row').count();
    await page.click('#recentQuestionsList .recent-row >> nth=0 >> [data-chat-act="archive"]');
    await page.waitForTimeout(120);
    const archiveTabVisible = await page.isVisible('#btnToggleRecentArchive');
    await page.click('#btnToggleRecentArchive');
    await page.waitForTimeout(120);
    const archivedRows = await page.locator('#recentQuestionsList .recent-row').count();
    await page.click('#recentQuestionsList .recent-row >> nth=0 >> [data-chat-act="delete"]');
    await page.waitForTimeout(120);
    const recentSectionHiddenAfterDel = !(await page.isVisible('#recentQuestionsSection'));
    record(
      'Recent conversations support archiving, viewing archived, and deleting',
      recentBefore === 1 && archiveTabVisible && archivedRows === 1 && recentSectionHiddenAfterDel,
      `before=${recentBefore}, archived=${archivedRows}, clearedAfterDel=${recentSectionHiddenAfterDel}`
    );

    const fakeThoughtCount = await page.locator('.thought-callout').count();
    const addThoughtBtnVisible = await page.isVisible('[data-act="edit-thought"]');
    record(
      'Honest My Thought: hidden when user wrote nothing, lightweight add button shown',
      fakeThoughtCount === 0 && addThoughtBtnVisible,
      `thoughtBoxes=${fakeThoughtCount}, addBtn=${addThoughtBtnVisible}`
    );

    const unitCountInPageMode = await page.locator('.hb-unit').count();
    const pagerVisible = await page.isVisible('.pager-bar');
    const treeFolders = await page.locator('#handbookToc .tree-folder-btn').count();
    record(
      'Handbook default Page View (1 unit + pager + collapsible multi-level tree)',
      unitCountInPageMode === 1 && pagerVisible && treeFolders >= 2,
      `unitsRendered=${unitCountInPageMode}, pager=${pagerVisible}, treeFolders=${treeFolders}`
    );

    const geoHandbookDesktop = await auditLayoutGeometry(page, 'Desktop 1440x900 Handbook Page View');
    record(geoHandbookDesktop.label, geoHandbookDesktop.issues.length === 0, geoHandbookDesktop.issues.join('; '));
    await page.screenshot({ path: path.join(SHOTS_DIR, '03-handbook-page-tree.png') });

    // Test Pager Prev button (since we jumped to newly saved 3rd unit)
    const counterBefore = await page.textContent('.pager-counter');
    await page.click('#btnPrevArticle');
    await page.waitForTimeout(150);
    const counterAfter = await page.textContent('.pager-counter');
    record('Pager button flips between articles cleanly', counterBefore !== counterAfter, `${counterBefore} -> ${counterAfter}`);

    // Test Inline Body Editing
    await page.click('[data-act="edit-unit"]');
    await page.waitForSelector('.hb-edit-card [data-field="body"]');
    const oldBody = await page.inputValue('.hb-edit-card [data-field="body"]');
    await page.fill('.hb-edit-card [data-field="body"]', `${oldBody}\n\n(Automated test edit verification)`);
    await page.click('[data-act="save-unit-edit"]');
    await page.waitForTimeout(150);
    const bodyNow = await page.textContent('.hb-unit-body');
    record('Inline principle body editor saves cleanly', Boolean(bodyNow?.includes('Automated test edit verification')));

    // Test Overview Cards View
    await page.click('[data-hb-mode="grid"]');
    await page.waitForSelector('.hb-preview-card');
    const cardCount = await page.locator('.hb-preview-card').count();
    record('Overview Cards view renders grouped summary cards', cardCount >= 3, `cards=${cardCount}`);
    await page.screenshot({ path: path.join(SHOTS_DIR, '04-handbook-cards-overview.png') });

    // Click card -> returns to Page View
    await page.click('.hb-preview-card >> nth=0');
    await page.waitForSelector('.hb-unit');
    const backToPage = await page.locator('.hb-unit').count();
    record('Clicking overview card enters focused Page View', backToPage === 1);

    // Test AI Organize + Undo
    await page.click('button:has-text("Organize")');
    await page.waitForSelector('#organizeModal.open .organize-chapter-card');
    const geoOrg = await auditLayoutGeometry(page, 'Organize Modal Containment');
    record(geoOrg.label, geoOrg.issues.length === 0, geoOrg.issues.join('; '));
    await page.click('#btnConfirmOrganize');
    await page.waitForTimeout(200);
    const undoBtnVisible = await page.isVisible('#btnUndoOrganize');
    record('AI Organize applies multi-level structure & exposes Undo button', undoBtnVisible);

    // Verify Gap Check is removed from Handbook UI
    const hbBodyText = await page.textContent('body');
    const noGapCheck = !hbBodyText.includes('Gap Check');
    record('Gap Check removed from Handbook UI', noGapCheck);

    // Test Export & Merge Studio (cross-handbook merge + reorder)
    await page.click('#btnOpenExportStudio');
    await page.waitForSelector('#exportStudioModal.open .export-note-row');
    const geoExp = await auditLayoutGeometry(page, 'Export Studio Modal Containment');
    record(geoExp.label, geoExp.issues.length === 0, geoExp.issues.join('; '));

    const initialExportRows = await page.locator('#exportNotesList .export-note-row').count();
    await page.selectOption('#exportAddHbSelect', 'hb-kitchen');
    await page.waitForTimeout(120);
    const mergedExportRows = await page.locator('#exportNotesList .export-note-row').count();
    await page.screenshot({ path: path.join(SHOTS_DIR, '05-export-merge-studio.png') });
    record(
      'Export Studio merges notes across handbooks',
      mergedExportRows > initialExportRows,
      `${initialExportRows} -> ${mergedExportRows} notes`
    );
    await page.click('#exportStudioModal [data-close-modal="exportStudioModal"]');

    // Test Share Card PNG Canvas rendering
    await page.click('[data-act="card"]');
    await page.waitForSelector('#shareCardModal.open #shareCardCanvas');
    const canvasDims = await page.evaluate(() => {
      const c = document.getElementById('shareCardCanvas');
      return { w: c?.width || 0, h: c?.height || 0 };
    });
    record('Share Card PNG renders valid high-DPI canvas', canvasDims.w === 900 && canvasDims.h >= 760, `${canvasDims.w}x${canvasDims.h}`);
    await page.click('#shareCardModal [data-close-modal="shareCardModal"]');

    // ----- 5. Dark Mode (via Settings -> Appearance) + In-App Update Check (Settings -> Workspace) -----
    await page.click('#btnOpenSettings');
    await page.waitForSelector('#settingsModal.open');
    await page.click('[data-settings-tab="workspace"]');
    await page.waitForSelector('#btnCheckUpdates');
    await page.click('#btnCheckUpdates');
    await page.waitForTimeout(250);
    const wsUpToDateText = await page.textContent('#wsUpdateTitle');
    record(
      'Settings -> Workspace Check for updates verifies current version cleanly',
      Boolean(wsUpToDateText && wsUpToDateText.includes('0.2.0') && wsUpToDateText.includes('✓')),
      wsUpToDateText?.trim() || ''
    );

    // Simulate a newly deployed version (0.3.0) and verify 1-click refresh button + bottom-left sidebar update indicator
    await page.route(`http://127.0.0.1:${port}/version.json*`, (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          version: '0.3.0',
          notes: 'Faster handbook search',
          downloadUrl: 'https://github.com/LemmaPen/WhyPen/releases',
        }),
      });
    });
    await page.click('#btnCheckUpdates');
    await page.waitForTimeout(250);
    const wsNewVerBtn = await page.textContent('#btnCheckUpdates');
    const wsNewVerTitle = await page.textContent('#wsUpdateTitle');
    const sidebarUpdateVisible = await page.isVisible('#btnSidebarUpdate');
    const sidebarUpdateSub = await page.textContent('#sidebarUpdateSub');
    record(
      'In-app update detects newer version and shows bottom-left sidebar update button',
      Boolean(wsNewVerTitle?.includes('0.3.0') && wsNewVerBtn?.includes('0.3.0') && sidebarUpdateVisible && sidebarUpdateSub?.includes('0.3.0')),
      `title="${wsNewVerTitle?.trim()}", sidebar="${sidebarUpdateSub?.trim()}"`
    );
    await page.unroute(`http://127.0.0.1:${port}/version.json*`);

    await page.click('[data-settings-tab="appearance"]');
    await page.click('#btnSetThemeDark');
    await page.click('#settingsModal [data-close-modal="settingsModal"]');
    await page.waitForTimeout(150);
    const geoSidebarUpdate = await auditLayoutGeometry(page, 'Desktop 1440x900 With Bottom-Left Update Button');
    record(geoSidebarUpdate.label, geoSidebarUpdate.issues.length === 0, geoSidebarUpdate.issues.join('; '));
    // Verify collapsed slim rail also keeps the update button neat (38px icon button)
    await page.click('#btnCollapseSidebar');
    await page.waitForTimeout(150);
    const collapsedUpdateRect = await page.evaluate(() => {
      const r = document.getElementById('btnSidebarUpdate')?.getBoundingClientRect();
      return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
    });
    record(
      'Bottom-left update button adapts cleanly to 56px slim icon rail',
      Boolean(collapsedUpdateRect && collapsedUpdateRect.w <= 42 && collapsedUpdateRect.h <= 40),
      collapsedUpdateRect ? `${collapsedUpdateRect.w}x${collapsedUpdateRect.h}px` : 'missing'
    );
    await page.click('#btnCollapseSidebar');
    await page.waitForTimeout(150);
    const darkAttr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    record('Dark Mode toggles cleanly', darkAttr === 'dark');
    await page.screenshot({ path: path.join(SHOTS_DIR, '06-handbook-dark-desktop.png') });

    // Tablet 900x720
    await page.setViewportSize({ width: 900, height: 720 });
    await page.waitForTimeout(180);
    const geoTablet = await auditLayoutGeometry(page, 'Tablet 900x720 Handbook');
    record(geoTablet.label, geoTablet.issues.length === 0, geoTablet.issues.join('; '));

    // Mobile 390x844 (Handbook + Explore)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(180);
    const geoMobileHb = await auditLayoutGeometry(page, 'Mobile 390x844 Handbook');
    record(geoMobileHb.label, geoMobileHb.issues.length === 0, geoMobileHb.issues.join('; '));
    await page.screenshot({ path: path.join(SHOTS_DIR, '07-mobile-handbook-dark.png') });

    await page.click('#btnOpenSidebar');
    await page.waitForTimeout(150);
    await page.click('#btnNavExplore');
    await page.waitForTimeout(180);
    const geoMobileExp = await auditLayoutGeometry(page, 'Mobile 390x844 Explore');
    record(geoMobileExp.label, geoMobileExp.issues.length === 0, geoMobileExp.issues.join('; '));
    await page.screenshot({ path: path.join(SHOTS_DIR, '08-mobile-explore-dark.png') });

    // ----- 6. Language Switch to Spanish -----
    await page.click('#btnLangSwitch');
    await page.click('.lang-menu-item:has-text("Español")');
    await page.waitForTimeout(150);
    const esLang = await page.evaluate(() => document.documentElement.lang);
    record('Topbar language switch to Spanish works cleanly', esLang === 'es');

    // ----- 7. Global Error Summary -----
    record('Zero browser console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    record('Zero uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
    record('Zero failed local HTTP responses', failedResponses.length === 0, failedResponses.join(' | '));

    const passed = results.filter((r) => r.passed).length;
    const failed = results.filter((r) => !r.passed).length;
    console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed.`);
    console.log(`Screenshots saved to: ${SHOTS_DIR}\n`);

    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (serverProc) serverProc.kill();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
