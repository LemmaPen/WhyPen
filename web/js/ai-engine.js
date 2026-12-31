// Unified AI Engine for WhyPen (Language-Aware)
//   Supports: Interactive Demo Mode | Local CLI Bridge | OpenAI-compatible API | Gemini API | Local Ollama

import { getDemoExplorations, getDemoGapChecks } from './demo-data.js';
import { getCurrentLang, getLangMeta } from './i18n.js';

function formatProfileBlock(profile) {
  if (!profile) return '';
  const parts = [];
  if (profile.summary) parts.push(`Background: ${profile.summary}`);
  if (profile.fluent?.length) parts.push(`Familiar (skip basic filler): ${profile.fluent.join(', ')}`);
  if (profile.working?.length) parts.push(`Working knowledge (brief recap only): ${profile.working.join(', ')}`);
  if (profile.unfamiliar?.length) parts.push(`Unfamiliar (plain analogies first, theory names last): ${profile.unfamiliar.join(', ')}`);
  return parts.length ? `\n[User Background Profile]\n${parts.join('\n')}\n` : '';
}

function formatExistingHandbooksIndex(handbooks) {
  const lines = [];
  for (const hb of handbooks || []) {
    for (const u of hb.units || []) {
      lines.push(`- [Handbook:${hb.id} "${hb.title}" | Unit:${u.id}] ${u.title} (${u.domain || 'Principle'})`);
    }
  }
  return lines.length ? `\n[User's Existing Handbooks Index]\n${lines.join('\n')}\n` : '';
}

function extractJsonObject(raw) {
  const txt = String(raw || '').trim();
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model did not return valid JSON. Please retry or switch model.');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

// Smart Effort Router: automatically chooses Fast / Balanced / Deep based on question & task complexity
export function resolveEffort({ setting = 'auto', task = 'explore', question = '', mode = 'free' } = {}) {
  const clean = String(setting || 'auto').toLowerCase();
  if (clean === 'low' || clean === 'medium' || clean === 'high') {
    return { resolved: clean, isAuto: false };
  }

  // Automatic routing
  if (task === 'organize' || task === 'gapCheck') {
    return { resolved: 'high', isAuto: true };
  }
  if (task === 'followUp') {
    if (mode === 'simpler' || mode === 'example') return { resolved: 'low', isAuto: true };
    if (mode === 'feynman' || mode === 'transfer') return { resolved: 'medium', isAuto: true };
    const qLen = String(question || '').trim().length;
    if (qLen >= 45 || /paradox|proof|mechanism|incentive|counterexample|trade-?off|systemic/i.test(question)) {
      return { resolved: 'high', isAuto: true };
    }
    return { resolved: 'medium', isAuto: true };
  }

  // Explore task: analyze question depth
  const q = String(question || '').trim();
  const deepPattern =
    /why.*(society|economy|economic|incentive|game theory|paradox|system|institution|inflation|bubble|trade-?off|mechanism|structural|equilibrium|market|viral)/i;
  if (deepPattern.test(q) || q.length >= 44) {
    return { resolved: 'high', isAuto: true };
  }
  if (q.length <= 12 && !/why|how/i.test(q)) {
    return { resolved: 'low', isAuto: true };
  }
  return { resolved: 'medium', isAuto: true };
}

async function callModelText({ settings, bridgeInfo, effort = 'medium', systemPrompt, userPrompt }) {
  const provider = settings.provider || 'demo';

  if (provider === 'credits') {
    if (!settings.creditsToken) {
      throw new Error('Please sign in to WhyPen Credits in Settings -> AI Engine first.');
    }
    const base = String(settings.creditsGatewayUrl || 'https://collab.lemmapen.com').replace(/\/+$/, '');
    const res = await fetch(`${base}/api/ai/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.creditsToken}`,
      },
      body: JSON.stringify({ effort, systemPrompt, userPrompt, app: 'whypen' }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 402 || data?.code === 'insufficient_credits') {
      if (typeof window !== 'undefined' && data?.balanceCredits != null) {
        window.dispatchEvent(
          new CustomEvent('whypen:credits-updated', { detail: { balanceAfter: Number(data.balanceCredits) } })
        );
      }
      throw new Error(data.error || 'Insufficient WhyPen Credits. Please top up in Settings -> AI Usage.');
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `WhyPen Credits gateway error (HTTP ${res.status})`);
    }
    if (typeof window !== 'undefined' && (data.balanceAfter != null || data.freePool)) {
      window.dispatchEvent(
        new CustomEvent('whypen:credits-updated', {
          detail: {
            balanceAfter: data.balanceAfter != null ? Number(data.balanceAfter) : null,
            creditsUsed: Number(data.creditsUsed || 0),
            modelUsed: data.modelUsed || '',
            freePool: data.freePool || null,
          },
        })
      );
    }
    return data.text || '';
  }

  if (provider === 'bridge') {
    if (!bridgeInfo?.available) {
      throw new Error('Local CLI Helper not detected. Start it via `npx github:LemmaPen/WhyPen` or WhyPen_Helper, or switch to Cloud Credits / OpenRouter / API / Demo mode in Settings.');
    }
    const base = bridgeInfo.baseUrl || '';
    const res = await fetch(`${base}/api/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bridgeInfo.token ? { 'X-WhyPen-Token': bridgeInfo.token } : {}),
      },
      body: JSON.stringify({
        cli: settings.bridgeCli || 'auto',
        model: settings.bridgeModel || '',
        effort,
        systemPrompt,
        userPrompt,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Local CLI error (HTTP ${res.status})`);
    }
    return data.text || '';
  }

  if (provider === 'openrouter') {
    if (!settings.openrouterApiKey) {
      throw new Error('Please click "Sign in with OpenRouter" in Settings first.');
    }
    const model = settings.openrouterModel || 'openrouter/free';
    const payload = {
      model,
      temperature: 0.65,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (/o1|o3|o4|r1|gpt-5|sonnet-4|opus-4|gemini-2\.5/i.test(model)) {
      payload.reasoning = { effort };
    }
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.openrouterApiKey}`,
        'HTTP-Referer': location.origin.startsWith('http') ? location.origin : 'https://whypen.lemmapen.com',
        'X-Title': 'WhyPen',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `OpenRouter request failed (HTTP ${res.status})`);
    }
    return data?.choices?.[0]?.message?.content || '';
  }

  if (provider === 'openai') {
    const base = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    if (!settings.openaiApiKey) {
      throw new Error('Please configure your OpenAI-compatible API Key in Settings first.');
    }
    const model = settings.openaiModel || 'deepseek-chat';
    const payload = {
      model,
      temperature: 0.65,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (/^(o1|o3|o4|gpt-5)/i.test(model)) {
      payload.reasoning_effort = effort;
    }
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.openaiApiKey}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `API request failed (HTTP ${res.status})`);
    }
    return data?.choices?.[0]?.message?.content || '';
  }

  if (provider === 'gemini') {
    if (!settings.geminiApiKey) {
      throw new Error('Please configure your Google Gemini API Key in Settings first.');
    }
    const model = settings.geminiModel || 'gemini-3-flash-preview';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.geminiApiKey)}`;
    const genCfg = { temperature: 0.65 };
    if (/2\.5/.test(model)) {
      const budgetMap = { low: 0, medium: 2048, high: 8192 };
      genCfg.thinkingConfig = { thinkingBudget: budgetMap[effort] ?? 2048 };
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: genCfg,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Gemini request failed (HTTP ${res.status})`);
    }
    return data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  }

  if (provider === 'ollama') {
    const base = (settings.ollamaBaseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: settings.ollamaModel || 'qwen2.5:7b',
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Ollama request failed (HTTP ${res.status}).`);
    }
    return data?.message?.content || '';
  }

  throw new Error('Demo mode');
}

function findLocalRelatedUnit(question, handbooks) {
  const q = String(question || '').toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const hb of handbooks || []) {
    for (const u of hb.units || []) {
      const kws = Array.isArray(u.keywords) ? u.keywords : [];
      let score = 0;
      for (const kw of kws) {
        if (kw && q.includes(String(kw).toLowerCase())) score += 2;
      }
      if (u.title && q.includes(u.title.slice(0, 4).toLowerCase())) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = { hb, unit: u, score };
      }
    }
  }
  return bestScore >= 2 ? best : null;
}

function buildDemoExploreResult(question, handbooks, lang) {
  const q = String(question || '').trim();
  const ql = q.toLowerCase();
  const explorations = getDemoExplorations(lang);

  for (const key of Object.keys(explorations)) {
    const preset = explorations[key];
    if (preset.match.some((m) => ql.includes(String(m).toLowerCase()))) {
      return {
        ...structuredClone(preset),
        question: q,
        isDemo: true,
      };
    }
  }

  const matched = findLocalRelatedUnit(q, handbooks);
  return {
    question: q,
    isDemo: true,
    isGenericDemo: true,
    suggestedHandbookId: matched?.hb?.id || '',
    suggestedHandbookTitle: matched?.hb?.title || 'Everyday Principles Notebook',
    directAnswer:
      `Great question! You are currently in **No-Key Demo Mode** (open Settings to connect Cloud Credits, OpenRouter, an API key, Ollama, or a local CLI via \`npx github:LemmaPen/WhyPen\`). Here is a preview of how WhyPen breaks "${q}" into clickable principle lenses:`,
    relatedUnitId: matched?.unit?.id || '',
    relatedHandbookId: matched?.hb?.id || '',
    relatedReason: matched ? `Detected a link with "${matched.unit.title}" in "${matched.hb.title}".` : '',
    lenses: [
      {
        id: 'lens-demo-mechanism',
        domain: 'First Principles · Core Mechanism',
        title: `What are the 2 decisive variables behind "${q.slice(0, 26)}${q.length > 26 ? '…' : ''}"?`,
        teaser: 'Skip rote checklists — look straight at the causal levers that flip the outcome.',
        body: 'WhyPen avoids disposable 1-2-3 lists and focuses on **causal mechanisms**: which hidden variable changes everything once you control it?\n\nConnect Cloud Credits, an API key, Ollama, or a local CLI via `npx github:LemmaPen/WhyPen` to generate live, tailored first-principles breakdowns for any question.',
        takeaway: 'Remember the governing variable, not a fragile step-by-step recipe.',
        followUps: [
          'What happens if we flip one of the governing variables?',
          'Under what boundary conditions does this mechanism stop holding?',
        ],
      },
      {
        id: 'lens-demo-lens',
        domain: 'Interdisciplinary Lens',
        title: 'See this through a reusable mental model',
        teaser: 'Plain intuition first, formal theory name last — zero pretentious jargon.',
        body: 'Everyday puzzles often mirror classic models from physics, economics, game theory, or psychology. WhyPen explains the mechanism in everyday language first, and names the model only after it clicks.',
        takeaway: 'Once a pattern has a clear mental handle, you spot it everywhere.',
      },
      {
        id: 'lens-demo-transfer',
        domain: 'Active Synthesis · Transfer',
        title: 'Apply this principle to two unrelated domains',
        teaser: 'Click "Probe / Explain in My Words" below to test your intuition and save it.',
        body: 'Try clicking **Probe / Explain in My Words** below to test **Analogy / Counterexample**, **Transfer to Other Cases**, or **Feynman Check**, then crystallize your own takeaway into a living handbook.',
        takeaway: 'Knowledge sticks when you actively choose, challenge, and restate it.',
      },
    ],
  };
}

export async function exploreQuestion({ question, handbooks, profile, settings, bridgeInfo, lang = getCurrentLang() }) {
  const effortMeta = resolveEffort({ setting: settings.effort, task: 'explore', question });
  if ((settings.provider || 'demo') === 'demo') {
    await new Promise((r) => setTimeout(r, 280));
    return { ...buildDemoExploreResult(question, handbooks, lang), effortMeta };
  }

  const langMeta = getLangMeta(lang);
  const systemPrompt = `You are WhyPen's first-principles thinking partner.
Core philosophy: Keep agency with the human. Uncover transferable principles and interdisciplinary theories from everyday questions — zero lecturing, zero condescension.
CRITICAL LANGUAGE RULE: Respond strictly in ${langMeta.aiName}.

Rules:
1. Give a crisp, practical 2–3 sentence direct takeaway first ("directAnswer") without withholding the answer.
2. Provide 3 distinct clickable Principle / Theory Lenses ("lenses") so the user chooses which ones to unfold.
3. In each lens body, explain the real mechanism with everyday intuition FIRST, and introduce formal theory names gently at the end.
4. Check [User's Existing Handbooks Index]: if this question shares a root principle with an existing unit, set relatedHandbookId, relatedUnitId, and relatedReason so past thoughts illuminate the new question. Also propose a short logical chapter name ("suggestedSection") where this fits in the handbook.
5. Output ONLY valid JSON matching this exact schema (no extra commentary):
{
  "directAnswer": "2-3 crisp sentences, **bold** key terms",
  "suggestedHandbookTitle": "Best fitting handbook title (reuse an existing title when closely related)",
  "suggestedSection": "Short logical chapter/section title inside that handbook",
  "relatedHandbookId": "existing handbook id or empty string",
  "relatedUnitId": "existing unit id or empty string",
  "relatedReason": "One concise sentence explaining how this connects to the past note (or empty)",
  "lenses": [
    {
      "id": "lens-1",
      "domain": "Discipline or lens tag",
      "title": "Insightful principle heading",
      "teaser": "One concise 15-30 word hook helping the user decide whether to unfold",
      "body": "2-3 clear paragraphs: plain mechanism first, formal concept last",
      "takeaway": "One transferable rule of thumb",
      "followUps": ["2-3 sharp, tempting follow-up questions the user might want to ask next about this exact principle"]
    }
  ]
}`;

  const userPrompt = `${formatProfileBlock(profile)}${formatExistingHandbooksIndex(handbooks)}\nUser question: ${question}`;
  const raw = await callModelText({ settings, bridgeInfo, effort: effortMeta.resolved, systemPrompt, userPrompt });
  const parsed = extractJsonObject(raw);

  const matchedHb =
    (handbooks || []).find((h) => h.id === parsed.relatedHandbookId) ||
    (handbooks || []).find((h) => h.title === parsed.suggestedHandbookTitle);

  return {
    question,
    isDemo: false,
    effortMeta,
    directAnswer: String(parsed.directAnswer || ''),
    suggestedHandbookId: matchedHb?.id || '',
    suggestedHandbookTitle: String(parsed.suggestedHandbookTitle || matchedHb?.title || 'Everyday Handbook'),
    suggestedSection: String(parsed.suggestedSection || ''),
    relatedHandbookId: String(parsed.relatedHandbookId || ''),
    relatedUnitId: String(parsed.relatedUnitId || ''),
    relatedReason: String(parsed.relatedReason || ''),
    lenses: Array.isArray(parsed.lenses)
      ? parsed.lenses.slice(0, 4).map((l, idx) => ({
          id: l.id || `lens-${idx + 1}`,
          domain: String(l.domain || 'First Principle'),
          title: String(l.title || `Principle Lens ${idx + 1}`),
          teaser: String(l.teaser || ''),
          body: String(l.body || ''),
          takeaway: String(l.takeaway || ''),
          followUps: Array.isArray(l.followUps) ? l.followUps.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3) : [],
        }))
      : [],
  };
}

export async function followUpOnPrinciple({
  mode,
  userInput,
  question,
  principle,
  thread,
  profile,
  settings,
  bridgeInfo,
  lang = getCurrentLang(),
}) {
  if ((settings.provider || 'demo') === 'demo') {
    await new Promise((r) => setTimeout(r, 240));
    const title = principle.title || 'this principle';
    if (mode === 'example') {
      return `**Everyday Analogy & Counterexample**:\n\nFor "${title}", think of it as a threshold switch — once that single condition breaks, surface tricks stop working.\n\n**Where does it fail?** Whenever the goal changes (e.g., gentle braising instead of high-heat searing, or habitual staples instead of novelty status goods), the boundary of the rule shifts. **Knowing the boundary makes the principle truly yours.**`;
    }
    if (mode === 'transfer') {
      const isKitchen = /cook|heat|moisture|protein|pan|physics|kitchen|sear/i.test(`${principle.domain} ${principle.title}`);
      return isKitchen
        ? `**Cross-Domain Transfer**:\n\nThe exact same physics transfers straight to other foods:\n1. **Pan-seared tofu without crumbling**: blot slices dry, use a hot pan + oil barrier, and wait for a crisp crust to self-release before flipping;\n2. **Crispy air-fryer wings**: pat marinade off the skin before lightly oiling — otherwise the first 10 minutes merely steam the chicken.`
        : `**Cross-Domain Transfer**:\n\nApply this exact same lens to two other everyday puzzles:\n1. **Limited-edition sneakers & luxury drops**: customers pay for scarcity signals, not extra walking comfort;\n2. **Deeply discounted annual gym memberships**: the business model relies on optimistic sign-ups paired with low repeat attendance.`;
    }
    if (mode === 'feynman') {
      return `**1. What you nailed**: Your plain-language summary ("${(userInput || '').slice(0, 48)}") hits the core causal mechanism cleanly.\n\n**2. One small angle to sharpen**: Try testing one boundary condition — what single change in context would flip this outcome?\n\n**Tip**: Click "+ Save My Words to Handbook" below to keep your own phrasing center stage!`;
    }
    if (mode === 'simpler') {
      return `**Plain-English Version**:\n\nStripping away all jargon from "${title}": **most outcomes are decided by one hidden switch early on, not by trying harder at the last step.** Control that switch and everything downstream gets effortless.`;
    }
    return `Following up on "${userInput}": this touches a sharp edge of "${title}". (Demo mode — connect Cloud Credits, a local CLI via \`npx github:LemmaPen/WhyPen\`, an API key, or Ollama in Settings for live reasoning.)`;
  }

  const langMeta = getLangMeta(lang);
  const modeInstructions = {
    free: 'Answer the follow-up concisely and sharply in 2-3 short paragraphs. No filler.',
    example: 'Provide 1 vivid everyday analogy AND 1 concrete counterexample showing where this principle stops applying.',
    transfer: 'Transfer this exact principle to 2 seemingly unrelated everyday or social phenomena so the user sees its universal reach.',
    feynman: 'The user is restating the concept in their own words (voluntary Feynman check). Respond warmly without lecturing: 1) **What you nailed**; 2) **One gap or boundary to sharpen**; 3) **One thoughtful light follow-up question**.',
    simpler: 'The user found the explanation too dense. Rewrite the core mechanism in plain, vivid everyday language with zero jargon (under 120 words).',
  };

  const systemPrompt = `You are WhyPen's inline thinking partner. Respond strictly in ${langMeta.aiName}.${formatProfileBlock(profile)}
Original question: ${question}
Principle block: ${principle.title} (${principle.domain || ''})
Body: ${principle.body}
Task: ${modeInstructions[mode] || modeInstructions.free}`;

  const historyText = (thread || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'WhyPen'}: ${m.text}`)
    .join('\n');

  const effortMeta = resolveEffort({ setting: settings.effort, task: 'followUp', question: userInput, mode });
  const userPrompt = `${historyText ? `[Prior follow-up]\n${historyText}\n\n` : ''}Current input: ${userInput || mode}`;
  return await callModelText({ settings, bridgeInfo, effort: effortMeta.resolved, systemPrompt, userPrompt });
}

export async function runHandbookGapCheck({ handbook, profile, settings, bridgeInfo, lang = getCurrentLang() }) {
  if ((settings.provider || 'demo') === 'demo') {
    await new Promise((r) => setTimeout(r, 250));
    const presets = getDemoGapChecks(lang);
    if (presets[handbook.id]) {
      return structuredClone(presets[handbook.id]);
    }
    return {
      summary: `"${handbook.title}" currently has ${(handbook.units || []).length} core principles. Exploring these 2 missing angles will round out your mental model:`,
      missing: [
        {
          title: 'Boundaries & Counterexamples: When do these rules fail?',
          reason: 'True mastery means knowing not just when a principle works, but where its edge lies.',
          question: `What are the most common counterexamples and misconceptions in "${handbook.title}"?`,
        },
        {
          title: 'From Isolated Principles to a 30-Second Checklist',
          reason: 'Connect your individual insights into one reusable decision framework.',
          question: `How can the core principles of "${handbook.title}" be combined into one practical framework?`,
        },
      ],
    };
  }

  const langMeta = getLangMeta(lang);
  const unitsSummary = (handbook.units || [])
    .map((u, i) => `${i + 1}. ${u.title} (${u.domain || ''}) — Origin: ${(u.origins || []).join(' / ')}`)
    .join('\n');

  const systemPrompt = `You are WhyPen's knowledge-structure coach. Respond strictly in ${langMeta.aiName}.
Perform a light Gap Check on the user's living handbook:
1. Briefly acknowledge the core backbone they have already built (1-2 sentences).
2. Suggest exactly 2 high-leverage missing puzzles that would complete their mental model, each with a natural starter question the user can click to explore.
3. Output ONLY valid JSON:
{
  "summary": "1-2 sentences summarizing what is built and what is next",
  "missing": [
    { "title": "Missing puzzle title", "reason": "Why it completes the picture", "question": "Concrete natural question to explore" }
  ]
}`;

  const effortMeta = resolveEffort({ setting: settings.effort, task: 'gapCheck' });
  const userPrompt = `${formatProfileBlock(profile)}\nHandbook: "${handbook.title}"\nDescription: ${handbook.description || ''}\nExisting principles:\n${unitsSummary || '(none yet)'}`;
  const raw = await callModelText({ settings, bridgeInfo, effort: effortMeta.resolved, systemPrompt, userPrompt });
  const parsed = extractJsonObject(raw);
  return {
    summary: String(parsed.summary || ''),
    missing: Array.isArray(parsed.missing) ? parsed.missing.slice(0, 3) : [],
  };
}

export async function organizeHandbook({ handbook, profile, settings, bridgeInfo, lang = getCurrentLang() }) {
  const units = handbook.units || [];
  if (units.length === 0) {
    return {
      summary: 'This handbook has no principles yet — save a few first.',
      chapters: [],
    };
  }

  const effortMeta = resolveEffort({ setting: settings.effort, task: 'organize' });

  if ((settings.provider || 'demo') === 'demo') {
    await new Promise((r) => setTimeout(r, 320));
    // Smart local grouping by domain / conceptual progression for instant demo
    const groups = new Map();
    for (const u of units) {
      const dom = String(u.domain || '').trim();
      let chName = '';
      if (/heat|moisture|physics|maillard|temperature/i.test(`${dom} ${u.title}`)) {
        chName = 'I. Heat Physics / Temperature & Maillard';
      } else if (/surface|protein|non-?stick|oil/i.test(`${dom} ${u.title}`)) {
        chName = 'I. Heat Physics / Surface & Non-Stick';
      } else if (/method|practice|workflow/i.test(`${dom} ${u.title}`)) {
        chName = 'II. Practice / Transferable Methods';
      } else if (/sociology|psychology|behavioral|bias|signal/i.test(`${dom} ${u.title}`)) {
        chName = 'I. Individual Lens / Psychology & Signals';
      } else if (/game|economics|incentive|barrier|strategy|market/i.test(`${dom} ${u.title}`)) {
        chName = 'II. Collective Lens / Games & Incentives';
      } else {
        chName = dom || 'Core Principles';
      }
      if (!groups.has(chName)) groups.set(chName, []);
      groups.get(chName).push(u.id);
    }
    const chapters = [...groups.entries()].map(([title, unitIds]) => ({
      title,
      reason: 'Grouped from foundational intuition to structural mechanism for smooth book-like reading.',
      unitIds,
    }));
    return {
      effortMeta,
      summary: `Grouped ${units.length} principles in "${handbook.title}" into ${chapters.length} logical chapters ordered from intuition to structure (your personal thoughts remain untouched).`,
      chapters,
    };
  }

  const langMeta = getLangMeta(lang);
  const unitList = units
    .map((u) => `- id: "${u.id}" | title: "${u.title}" | domain: "${u.domain || ''}" | section: "${u.section || ''}" | thought: "${(u.thought || '').slice(0, 80)}"`)
    .join('\n');

  const systemPrompt = `You are WhyPen's handbook structure architect. Respond strictly in ${langMeta.aiName}.
Your job is to help the user organize their living handbook into a clean, multi-level hierarchical taxonomy (1 to 3 levels using " / " separator, e.g. "Part I: Foundations / Heat Control"):
1. Group ALL existing unit IDs into logical multi-level category paths ("chapters"), ordered from foundational intuition → deeper mechanisms → transferable practice.
2. Every single existing unit ID MUST appear exactly once across all chapters (never drop or invent unit IDs).
3. Use " / " to create parent / sub-category hierarchy whenever topics naturally nest (2 levels is ideal when there are 3+ notes).
4. Output ONLY valid JSON:
{
  "summary": "1-2 crisp sentences explaining the logic of this multi-level organization",
  "chapters": [
    {
      "title": "Top Category / Subcategory (using ' / ' for hierarchy)",
      "reason": "One short sentence on why these notes belong together",
      "unitIds": ["u-1", "u-2"]
    }
  ]
}`;

  const userPrompt = `${formatProfileBlock(profile)}\nHandbook: "${handbook.title}"\nDescription: ${handbook.description || ''}\nExisting Units:\n${unitList}`;
  const raw = await callModelText({ settings, bridgeInfo, effort: effortMeta.resolved, systemPrompt, userPrompt });
  const parsed = extractJsonObject(raw);

  // Guarantee every existing unit ID is preserved exactly once
  const validIds = new Set(units.map((u) => u.id));
  const seen = new Set();
  const chapters = [];
  for (const ch of Array.isArray(parsed.chapters) ? parsed.chapters : []) {
    const cleanIds = [];
    for (const id of Array.isArray(ch.unitIds) ? ch.unitIds : []) {
      if (validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        cleanIds.push(id);
      }
    }
    if (cleanIds.length) {
      chapters.push({
        title: String(ch.title || 'Core Principles'),
        reason: String(ch.reason || ''),
        unitIds: cleanIds,
      });
    }
  }
  const leftovers = units.map((u) => u.id).filter((id) => !seen.has(id));
  if (leftovers.length) {
    chapters.push({
      title: 'Additional Principles',
      reason: '',
      unitIds: leftovers,
    });
  }

  return {
    effortMeta,
    summary: String(parsed.summary || ''),
    chapters,
  };
}
