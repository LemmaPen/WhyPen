# WhyPen — Product & Architecture Design

> **Tagline**: *Ask a question. Uncover the principles. Own the knowledge.*  
> **Live Web App**: [whypen.lemmapen.com](https://whypen.lemmapen.com) · **Repository**: [github.com/LemmaPen/WhyPen](https://github.com/LemmaPen/WhyPen)

---

## 1. Vision & First Principles

Most AI learning tools fall into one of two failure modes:

| Paradigm | Examples | Strength | Structural Flaw |
| :--- | :--- | :--- | :--- |
| **Ephemeral Q&A Chat** | General chatbots | Full user agency — ask anything anytime | Insights vanish into unorganized chat history; zero cumulative structure |
| **Scripted AI Tutor** | Automated coursebots | Attempts structured curricula | Strips away user agency — forces quizzes and rigid syllabi that cause fatigue |

**WhyPen targets the missing quadrant: High Human Agency × High Structural Synthesis.**

1. **Everyday curiosity as the entry point**: People rarely sit down to outline a textbook from scratch, yet they constantly ask concrete questions (*"Why does steak sear better when patted dry?"*, *"Why do viral pop-up cafes have huge lines yet close within a year?"*).
2. **Immediate answer first, principles on demand**: Never gatekeep the practical answer behind Socratic riddles. Deliver a crisp 3-line answer immediately, then lay out 2–4 clickable **Principle / Theory Lenses** so the user chooses which depth to explore.
3. **Human judgment at the center**: Reject auto-generated 50-page AI encyclopedias. Every unit saved to a **Living Handbook** reflects deliberate user choices (which lens to unfold, what to challenge, and optional personal takeaways written honestly by the human).
4. **Cross-question synthesis**: Connect insights across sessions into portable Markdown handbooks, and surface relevant past notes whenever a new question shares an underlying mechanism.

---

## 2. Core Interaction Loop

```mermaid
flowchart TD
  Q["Everyday Question\n(cooking, economics, science, decisions)"] --> L1["1. Direct 3-Line Answer\n+ 2–4 Clickable Principle Lenses"]
  L1 -->|"User chooses which lens to unfold"| L2["2. Principle Block Unfolds In-Place\n(skip what you already know)"]
  L2 --> D["3. Inline Follow-Up Drawer\nFree follow-ups + Analogy / Transfer / Explain in My Words"]
  D -->|"One-click Save to Handbook"| H["4. Portable Handbook Unit\nOrigin Question · Core Principle · Optional My Thought"]
  H -->|"Cross-question recall"| NET["5. Living Handbook\nMulti-level chapter tree · AI Organize · Article paging"]
  NET --> EXP["6. Zero-Backend Exporters\nPure .md · Interactive .html · Print .pdf · Share Card .png"]
```

### 2.1 User-Driven Probing
- **Two-layer response**:
  1. **Direct Answer**: 2–3 crisp sentences answering the immediate practical question.
  2. **Principle Lenses (collapsed cards)**: 2–4 distinct interdisciplinary or first-principles angles. Clicking a lens unfolds the mechanism in plain language first, introducing formal theory names only after intuition clicks.
- **Inline follow-up drawer**:
  - Opens directly beneath an unfolded principle with 2–3 tailored follow-up suggestions plus 3 voluntary action chips: **Analogy & Counterexample**, **Transfer to Other Cases**, and **Explain in My Words** (a lightweight voluntary Feynman check).
- **Lightweight background calibration**:
  - Subtle **Already familiar** / **Make it simpler** controls update a local 3-tier familiarity profile (`Fluent`, `Working`, `Unfamiliar`) so future explanations match the reader's background without filler or unnecessary jargon.

### 2.2 Portable Outputs
- **Living Handbooks**: Multi-level chapter hierarchy (`Part / Subtopic`), article-by-article paged reading, overview cards, inline body editing, and reversible **AI Organize** with one-click Undo.
- **Four zero-backend export formats** (with cross-handbook merging and custom ordering):
  1. **Markdown (`.md`)**: Canonical local-first source of truth, compatible with Obsidian, Git, and any text editor.
  2. **Self-contained interactive HTML (`.html`)**: Single offline file with sidebar TOC, domain filtering, and paged/continuous reader modes.
  3. **Print-ready PDF (`.pdf`)**: Clean editorial `@media print` stylesheet.
  4. **Thinking Card (`.png`)**: High-DPI canvas export highlighting the origin question, core principle, and personal takeaway.

---

## 3. Architecture: One Codebase, Two Modes

WhyPen is **100% local-first with zero external npm dependencies**. The same static web frontend automatically adapts its storage and AI adapters to the host environment:

```text
WhyPen/
├── README.md                    # Quick start & feature overview
├── DESIGN.md                    # Product & architecture design
├── package.json                 # Enables `npx github:LemmaPen/WhyPen`
├── wrangler.toml                # Cloudflare Workers Static Assets deployment
├── bridge/
│   └── server.mjs               # Zero-dependency Node.js local bridge (127.0.0.1)
├── helper/
│   ├── WhyPen_Helper.vbs        # Silent Windows system tray launcher
│   ├── whypen-tray.ps1          # Windows tray menu & lifecycle manager
│   ├── Create_Desktop_Shortcut.bat
│   └── WhyPen_Helper.command    # macOS double-click launcher
├── credits-worker/              # Optional Cloudflare Workers + D1 metered proxy template
└── web/
    ├── index.html               # Single-page editorial UI (PWA-ready)
    ├── manifest.json            # Web App Manifest
    ├── styles.css               # Paper-and-ink light/dark theme + print + responsive layout
    └── js/
        ├── i18n.js              # 6-language UI localization (English default + browser detection)
        ├── icons.js             # Monochrome SVG icon set
        ├── demo-data.js         # Initial sample handbooks & starter topic seeds
        ├── storage.js           # IndexedDB / File System Access API / Local Bridge .md sync
        ├── ai-engine.js         # Multi-engine adapter (Credits / OpenRouter / API / Local CLI / Ollama)
        ├── openrouter-oauth.js  # Zero-backend OpenRouter OAuth 2.0 PKCE
        ├── exporters.js         # .md / interactive .html / .pdf / .png exporters
        └── app.js               # State machine, canvas, handbook reader, and export studio
```

| Dimension | Mode A: Public Web App (`whypen.lemmapen.com`) | Mode B: Local Bridge (`npx github:LemmaPen/WhyPen` / Tray Helper) |
| :--- | :--- | :--- |
| **Best For** | Instant trial, everyday web & mobile users | Desktop users with local AI CLIs or local Markdown vaults |
| **AI Engines** | WhyPen Cloud Credits (daily free pool + packs), OpenRouter OAuth, BYO API Key, Local Ollama | All web engines plus local `claude`, `codex`, `gemini`, and `agy` CLI detection |
| **Storage** | Browser IndexedDB (+ Chromium File System Access `.md` folder sync) | Reads & writes real `.md` handbooks directly inside `~/WhyPen-Notebooks` |
| **Security Model** | Static client; keys stay in browser storage; optional metered proxy keeps upstream secrets server-side | Strictly binds `127.0.0.1`, allowlisted CORS origins, per-session token, `shell: false` CLI execution in `os.tmpdir()`, strict static path containment |

---

## 4. Relationship with LemmaPen

- **WhyPen** (MIT open-source): Everyday curiosity, general first-principles learning, and portable personal handbooks.
- **LemmaPen** ([lemmapen.com](https://lemmapen.com)): Research-grade desktop environment for PDF reading, live Markdown/LaTeX boards, local TeX compilation, and end-to-end encrypted real-time collaboration.

WhyPen shares zero closed-source code with LemmaPen; both optionally connect to the same account and one-time AI credits wallet for users who want zero-config cloud access.
