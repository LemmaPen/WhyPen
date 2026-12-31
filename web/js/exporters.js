// Multi-Format Zero-Backend Exporters for WhyPen (Language-Aware)
//   1. Pure Markdown (.md)
//   2. Self-Contained Interactive Single-File HTML (.html)
//   3. Editorial Print PDF (window.print with @media print)
//   4. High-DPI Shareable Thinking Card (.png) via HTML5 Canvas

import { serializeHandbookToMarkdown, splitSectionPath, slugify, todayStr } from './storage.js';
import { getCurrentLang, getLangMeta, t } from './i18n.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSimpleMarkdownHtml(md) {
  const safe = escapeHtml(md || '');
  return safe
    .split(/\n{2,}/)
    .map((para) => {
      const formatted = para
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br />');
      return `<p>${formatted}</p>`;
    })
    .join('\n');
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function exportHandbookMarkdown(hb, lang = getCurrentLang(), opts = {}) {
  const md = serializeHandbookToMarkdown(hb, lang, opts);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${hb.slug || slugify(hb.title, 'handbook')}.md`);
}

function buildExportHtmlString(hb, lang = getCurrentLang(), opts = {}) {
  const {
    keepHierarchy = true,
    includeOrigins = true,
    includeThoughts = true,
  } = opts || {};
  const meta = getLangMeta(lang);
  const units = hb.units || [];
  const domains = [...new Set(units.map((u) => u.domain).filter(Boolean))];
  const hasSections = keepHierarchy && units.some((u) => splitSectionPath(u.section).length > 0);

  let prevTocPath = [];
  const tocItems = units
    .map((u, i) => {
      const segs = keepHierarchy ? splitSectionPath(u.section) : [];
      let prefix = '';
      if (hasSections && segs.length) {
        let common = 0;
        while (common < prevTocPath.length && common < segs.length && prevTocPath[common] === segs[common]) common++;
        for (let d = common; d < segs.length; d++) {
          prefix += `<div class="toc-sec depth-${Math.min(2, d)}">${escapeHtml(segs[d])}</div>`;
        }
        prevTocPath = segs;
      }
      const indentCls = segs.length ? ` indent-${Math.min(2, segs.length)}` : '';
      return `${prefix}<a class="toc-item${indentCls}" data-idx="${i}" href="#unit-${i + 1}"><span>${String(i + 1).padStart(2, '0')}</span>${escapeHtml(u.title)}</a>`;
    })
    .join('\n');

  const filterChips = domains.length > 1
    ? `<div class="filters">
        <button class="f-btn active" data-domain="all">${escapeHtml(t('expHtmlAll', { n: units.length }, lang))}</button>
        ${domains.map((d) => `<button class="f-btn" data-domain="${escapeHtml(d)}">${escapeHtml(d)}</button>`).join('')}
      </div>`
    : '';

  let prevPath = [];
  const unitBlocks = units
    .map((u, i) => {
      const segs = keepHierarchy ? splitSectionPath(u.section) : [];
      let secHeader = '';
      if (hasSections && segs.length) {
        let common = 0;
        while (common < prevPath.length && common < segs.length && prevPath[common] === segs[common]) common++;
        for (let d = common; d < segs.length; d++) {
          secHeader += `<div class="chapter-h depth-${Math.min(2, d)}">${escapeHtml(segs[d])}</div>`;
        }
        prevPath = segs;
      }
      const pathChip = segs.length ? `<div class="unit-path">${escapeHtml(segs.join(' / '))}</div>` : '';
      const originsHtml = includeOrigins && (u.origins || []).length
        ? `<details class="origin-box" open>
            <summary>${escapeHtml(t('expHtmlOriginSummary', { n: u.origins.length }, lang))}</summary>
            <ul>${u.origins.map((q) => `<li>${escapeHtml(q)}</li>`).join('')}</ul>
          </details>`
        : '';
      const thoughtHtml = includeThoughts && u.thought && u.thought.trim()
        ? `<div class="thought">
            <div class="thought-label">${escapeHtml(t('thoughtLabel', {}, lang))}</div>
            <p>${escapeHtml(u.thought).replace(/\n/g, '<br />')}</p>
          </div>`
        : '';
      return `${secHeader}<article class="unit" id="unit-${i + 1}" data-idx="${i}" data-domain="${escapeHtml(u.domain || '')}">
        ${pathChip}
        <div class="unit-meta">
          ${u.domain ? `<span class="badge">${escapeHtml(u.domain)}</span>` : '<span></span>'}
          <span class="date">${escapeHtml(u.updatedAt || hb.updatedAt || todayStr())}</span>
        </div>
        <h3>${escapeHtml(u.title)}</h3>
        ${originsHtml}
        <div class="prose">${renderSimpleMarkdownHtml(u.body)}</div>
        ${thoughtHtml}
      </article>`;
    })
    .join('\n');

  const lblPage = escapeHtml(t('viewModePage', {}, lang));
  const lblAll = escapeHtml(t('viewModeAll', {}, lang));
  const lblPrev = escapeHtml(t('prevArticle', {}, lang));
  const lblNext = escapeHtml(t('nextArticle', {}, lang));

  return `<!doctype html>
<html lang="${escapeHtml(meta.htmlLang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(hb.title)} — WhyPen</title>
  <style>
    :root { --bg:#faf8f4; --surface:#fff; --ink:#1c1917; --soft:#57534e; --muted:#8a837a; --border:#e7e1d6; --accent:#b45309; --accent-bg:#fffbeb; --accent-bd:#f3d48c; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--ink); font-family:"Inter","PingFang SC","Microsoft YaHei",system-ui,sans-serif; line-height:1.8; }
    .wrap { max-width:1080px; margin:0 auto; padding:36px 24px 80px; display:grid; grid-template-columns:250px minmax(0,1fr); gap:44px; align-items:start; }
    aside { position:sticky; top:24px; max-height:calc(100vh - 48px); overflow-y:auto; }
    .toc-title { font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); margin-bottom:10px; font-weight:600; }
    .toc-sec { margin-top:12px; font-size:12.5px; font-weight:700; color:var(--ink); }
    .toc-sec.depth-1 { padding-left:10px; font-size:12px; color:var(--accent); font-weight:600; margin-top:6px; }
    .toc-sec.depth-2 { padding-left:18px; font-size:11.5px; color:var(--soft); font-weight:600; margin-top:4px; }
    .toc-item { display:flex; gap:8px; text-decoration:none; color:var(--soft); font-size:13px; padding:5px 6px; border-radius:6px; line-height:1.4; }
    .toc-item.indent-1 { padding-left:14px; }
    .toc-item.indent-2 { padding-left:22px; }
    .toc-item:hover { color:var(--accent); background:#f3efe8; }
    .toc-item.active { color:var(--accent); background:var(--accent-bg); font-weight:600; }
    .toc-item span { font-family:ui-monospace,monospace; color:var(--muted); font-size:11.5px; }
    header { padding-bottom:20px; border-bottom:1px solid var(--border); margin-bottom:24px; }
    .kicker { font-size:11px; letter-spacing:.1em; color:var(--accent); font-weight:600; }
    .head-row { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
    h1 { margin:8px 0 8px; font-family:"Noto Serif SC",Georgia,serif; font-size:30px; line-height:1.25; }
    .mode-seg { display:inline-flex; border:1px solid var(--border); border-radius:8px; background:var(--surface); padding:2px; gap:2px; }
    .mode-seg button { border:none; background:transparent; color:var(--soft); padding:4px 10px; border-radius:6px; font-size:12px; cursor:pointer; }
    .mode-seg button.active { background:#1c1917; color:#faf8f4; font-weight:600; }
    .desc { margin:0; color:var(--soft); font-size:15px; }
    .filters { display:flex; gap:8px; flex-wrap:wrap; margin-top:14px; }
    .f-btn { border:1px solid var(--border); background:var(--surface); color:var(--soft); padding:4px 11px; border-radius:99px; font-size:12.5px; cursor:pointer; }
    .f-btn.active { border-color:var(--accent); background:var(--accent-bg); color:var(--accent); font-weight:600; }
    .chapter-h { margin:28px 0 4px; padding-bottom:6px; border-bottom:2px solid #d5ccbc; font-family:"Noto Serif SC",Georgia,serif; font-size:18px; font-weight:700; color:var(--accent); }
    .chapter-h.depth-1 { border-bottom:1px dashed #e7e1d6; font-size:15px; color:var(--ink); margin-top:18px; }
    .chapter-h.depth-2 { border:none; font-size:13.5px; color:var(--soft); margin-top:12px; }
    body.paged-mode .chapter-h { display:none; }
    .unit { padding:24px 0; border-bottom:1px solid var(--border); }
    .unit.hidden { display:none; }
    .unit-path { font-size:12px; color:var(--muted); margin-bottom:6px; }
    .unit-meta { display:flex; align-items:center; justify-content:space-between; margin-bottom:8px; }
    .badge { font-size:11.5px; font-weight:600; color:var(--accent); background:var(--accent-bg); border:1px solid var(--accent-bd); padding:2px 9px; border-radius:99px; }
    .date { font-size:12px; color:var(--muted); }
    h3 { margin:0 0 12px; font-family:"Noto Serif SC",Georgia,serif; font-size:22px; line-height:1.35; }
    .origin-box { background:#f4f0e8; border-radius:8px; padding:10px 14px; margin-bottom:14px; font-size:13.5px; color:var(--soft); }
    .origin-box summary { cursor:pointer; font-weight:500; }
    .origin-box ul { margin:6px 0 0; padding-left:18px; }
    .prose p { margin:0 0 12px; font-size:15.5px; }
    .prose code { background:#f3efe8; padding:1px 5px; border-radius:4px; font-size:13.5px; }
    .thought { margin-top:16px; padding:14px 18px; border-radius:8px; background:var(--accent-bg); border:1px solid var(--accent-bd); border-left:4px solid var(--accent); }
    .thought-label { font-size:11.5px; font-weight:700; color:var(--accent); margin-bottom:4px; }
    .thought p { margin:0; font-size:15px; }
    .pager { display:none; align-items:center; justify-content:space-between; gap:12px; padding:16px 0; border-top:1px solid var(--border); margin-top:12px; }
    body.paged-mode .pager { display:flex; }
    .pager button { border:1px solid #d5ccbc; background:var(--surface); padding:6px 12px; border-radius:8px; font-size:13px; cursor:pointer; }
    .pager button:disabled { opacity:.4; cursor:not-allowed; }
    .pager span { font-size:13px; color:var(--muted); }
    footer { margin-top:40px; padding-top:18px; border-top:1px solid var(--border); font-size:12.5px; color:var(--muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px; }
    footer a { color:var(--accent); text-decoration:none; }
    @media (max-width:820px) { .wrap { grid-template-columns:1fr; gap:20px; } aside { position:static; max-height:none; padding-bottom:14px; border-bottom:1px solid var(--border); } }
    @media print { aside, .filters, .mode-seg, .pager { display:none !important; } .wrap { display:block; padding:0; } body.paged-mode .chapter-h { display:block !important; } .unit { display:block !important; break-inside:avoid; } }
  </style>
</head>
<body class="${units.length > 1 ? 'paged-mode' : ''}">
  <div class="wrap">
    <aside>
      <div class="toc-title">${escapeHtml(t('expHtmlToc', { n: units.length }, lang))}</div>
      ${tocItems}
    </aside>
    <main>
      <header>
        <div class="kicker">WHYPEN LIVING HANDBOOK</div>
        <div class="head-row">
          <h1>${hb.emoji ? escapeHtml(hb.emoji) + ' ' : ''}${escapeHtml(hb.title)}</h1>
          ${units.length > 1 ? `<div class="mode-seg"><button id="mPage" class="active">${lblPage}</button><button id="mAll">${lblAll}</button></div>` : ''}
        </div>
        ${hb.description ? `<p class="desc">${escapeHtml(hb.description)}</p>` : ''}
        ${filterChips}
      </header>
      ${unitBlocks}
      ${units.length > 1 ? `<div class="pager"><button id="btnPrev">${lblPrev}</button><span id="pagerInfo">1 / ${units.length}</span><button id="btnNext">${lblNext}</button></div>` : ''}
      <footer>
        <span>${escapeHtml(t('expHtmlFooterLeft', { date: hb.updatedAt || todayStr() }, lang))}</span>
        <span>${t('expHtmlFooterRight', {}, lang)}</span>
      </footer>
    </main>
  </div>
  <script>
    const units = [...document.querySelectorAll('.unit')];
    const tocLinks = [...document.querySelectorAll('.toc-item')];
    let cur = 0, paged = document.body.classList.contains('paged-mode'), activeDomain = 'all';
    function sync() {
      const visible = units.filter(u => activeDomain === 'all' || u.dataset.domain === activeDomain);
      if (cur >= visible.length) cur = Math.max(0, visible.length - 1);
      units.forEach(u => {
        const inDomain = activeDomain === 'all' || u.dataset.domain === activeDomain;
        const show = paged ? (inDomain && visible[cur] === u) : inDomain;
        u.classList.toggle('hidden', !show);
      });
      tocLinks.forEach((a, i) => a.classList.toggle('active', paged && units[i] === visible[cur]));
      const info = document.getElementById('pagerInfo');
      if (info) info.textContent = visible.length ? (cur + 1) + ' / ' + visible.length : '0 / 0';
      const bp = document.getElementById('btnPrev'), bn = document.getElementById('btnNext');
      if (bp) bp.disabled = cur <= 0;
      if (bn) bn.disabled = cur >= visible.length - 1;
    }
    document.getElementById('mPage')?.addEventListener('click', () => { paged = true; document.body.classList.add('paged-mode'); document.getElementById('mPage').classList.add('active'); document.getElementById('mAll').classList.remove('active'); sync(); });
    document.getElementById('mAll')?.addEventListener('click', () => { paged = false; document.body.classList.remove('paged-mode'); document.getElementById('mAll').classList.add('active'); document.getElementById('mPage').classList.remove('active'); sync(); });
    document.getElementById('btnPrev')?.addEventListener('click', () => { if (cur > 0) { cur--; sync(); window.scrollTo({ top: 0, behavior: 'smooth' }); } });
    document.getElementById('btnNext')?.addEventListener('click', () => { cur++; sync(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    tocLinks.forEach((a, i) => a.addEventListener('click', (e) => { if (paged) { e.preventDefault(); activeDomain = 'all'; cur = i; sync(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }));
    document.querySelectorAll('.f-btn').forEach(btn => btn.addEventListener('click', () => {
      document.querySelectorAll('.f-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeDomain = btn.dataset.domain;
      cur = 0;
      sync();
    }));
    sync();
  </script>
</body>
</html>`;
}

export function exportHandbookInteractiveHtml(hb, lang = getCurrentLang(), opts = {}) {
  const html = buildExportHtmlString(hb, lang, opts);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(blob, `${hb.slug || slugify(hb.title, 'handbook')}.html`);
}

export function exportHandbookPdf(hb = null, lang = getCurrentLang(), opts = {}) {
  if (!hb) {
    window.print();
    return;
  }
  // Print the exact custom/merged selection via an isolated iframe so multi-handbook merges print cleanly
  const html = buildExportHtmlString(hb, lang, opts);
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  iframe.contentDocument.open();
  iframe.contentDocument.write(html);
  iframe.contentDocument.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 1200);
  }, 200);
}

function wrapCanvasText(ctx, text, maxWidth) {
  const lines = [];
  const paragraphs = String(text || '').replace(/\*\*/g, '').split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    // Word-aware wrapping for Latin languages, char-aware for CJK
    const hasSpaces = /\s/.test(para);
    if (hasSpaces && !/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(para)) {
      const words = para.split(/\s+/);
      let cur = '';
      for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(test).width > maxWidth && cur) {
          lines.push(cur);
          cur = w;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
    } else {
      let cur = '';
      for (const ch of para) {
        const test = cur + ch;
        if (ctx.measureText(test).width > maxWidth && cur) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
    }
  }
  return lines;
}

export function renderThinkingCardToCanvas(canvas, { handbookTitle, unit, lang = getCurrentLang() }) {
  const W = 900;
  const padX = 68;
  const contentW = W - padX * 2;
  const ctx = canvas.getContext('2d');

  ctx.font = '700 38px "Noto Serif SC", "Songti SC", Georgia, serif';
  const titleLines = wrapCanvasText(ctx, unit.title || '', contentW);

  const originText = (unit.origins && unit.origins[0]) ? `${t('cardQuestionPrefix', {}, lang)}${unit.origins[0]}` : '';
  ctx.font = '500 23px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
  const originLines = originText ? wrapCanvasText(ctx, originText, contentW - 36) : [];

  const cleanBody = String(unit.body || '').replace(/\*\*/g, '').trim();
  const maxBodyChars = lang === 'en' || lang === 'es' || lang === 'fr' ? 320 : 210;
  const bodySnippet = cleanBody.length > maxBodyChars ? cleanBody.slice(0, maxBodyChars - 2) + '…' : cleanBody;
  ctx.font = '400 24px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
  const bodyLines = wrapCanvasText(ctx, bodySnippet, contentW);

  const thoughtText = (unit.thought || '').trim();
  ctx.font = '500 25px "Noto Serif SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  const thoughtLines = thoughtText ? wrapCanvasText(ctx, thoughtText, contentW - 52) : [];

  let H = 140;
  H += titleLines.length * 52 + 24;
  if (originLines.length) H += originLines.length * 35 + 42;
  H += bodyLines.length * 38 + 38;
  if (thoughtLines.length) H += thoughtLines.length * 40 + 92;
  H += 110;
  H = Math.max(760, Math.min(1560, H));

  canvas.width = W;
  canvas.height = H;

  ctx.fillStyle = '#faf8f4';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#b45309';
  ctx.fillRect(0, 0, W, 10);

  ctx.strokeStyle = '#e7e1d6';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  let y = 84;

  ctx.fillStyle = '#b45309';
  ctx.font = '600 19px "Inter", "PingFang SC", sans-serif';
  ctx.fillText(`${t('cardHeaderPrefix', {}, lang)}${handbookTitle || 'Handbook'}`, padX, y);

  if (unit.domain) {
    ctx.fillStyle = '#8a837a';
    ctx.font = '500 19px "Inter", "PingFang SC", sans-serif';
    const domW = ctx.measureText(unit.domain).width;
    ctx.fillText(unit.domain, W - padX - domW, y);
  }
  y += 50;

  ctx.fillStyle = '#1c1917';
  ctx.font = '700 38px "Noto Serif SC", "Songti SC", Georgia, serif';
  for (const ln of titleLines) {
    ctx.fillText(ln, padX, y);
    y += 52;
  }
  y += 10;

  if (originLines.length) {
    const boxH = originLines.length * 35 + 26;
    ctx.fillStyle = '#f3efe8';
    ctx.fillRect(padX, y, contentW, boxH);
    ctx.fillStyle = '#57534e';
    ctx.font = '500 23px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
    let oy = y + 35;
    for (const ln of originLines) {
      ctx.fillText(ln, padX + 18, oy);
      oy += 35;
    }
    y += boxH + 32;
  }

  ctx.fillStyle = '#292524';
  ctx.font = '400 24px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
  for (const ln of bodyLines) {
    if (ln) ctx.fillText(ln, padX, y);
    y += 38;
  }
  y += 22;

  if (thoughtLines.length) {
    const tBoxH = thoughtLines.length * 40 + 70;
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(padX, y, contentW, tBoxH);
    ctx.strokeStyle = '#f3d48c';
    ctx.lineWidth = 2;
    ctx.strokeRect(padX, y, contentW, tBoxH);
    ctx.fillStyle = '#b45309';
    ctx.fillRect(padX, y, 8, tBoxH);

    ctx.fillStyle = '#b45309';
    ctx.font = '700 20px "Inter", "PingFang SC", sans-serif';
    ctx.fillText(t('thoughtLabel', {}, lang), padX + 28, y + 36);

    ctx.fillStyle = '#1c1917';
    ctx.font = '500 25px "Noto Serif SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    let ty = y + 74;
    for (const ln of thoughtLines) {
      ctx.fillText(ln, padX + 28, ty);
      ty += 40;
    }
  }

  const fy = H - 54;
  ctx.strokeStyle = '#e7e1d6';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, fy - 34);
  ctx.lineTo(W - padX, fy - 34);
  ctx.stroke();

  ctx.fillStyle = '#1c1917';
  ctx.font = '700 21px "Noto Serif SC", Georgia, serif';
  ctx.fillText('WhyPen', padX, fy);
  ctx.fillStyle = '#8a837a';
  ctx.font = '400 18px "Inter", "PingFang SC", sans-serif';
  ctx.fillText(t('cardFooterTagline', {}, lang), padX + 86, fy);

  const rightText = 'Open-Source by LemmaPen';
  const rw = ctx.measureText(rightText).width;
  ctx.fillText(rightText, W - padX - rw, fy);
}

export function downloadCanvasPng(canvas, filename) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    triggerDownload(blob, filename);
  }, 'image/png');
}
