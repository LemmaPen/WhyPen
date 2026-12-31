# WhyPen

**Turn everyday questions into structured, local-first Markdown handbooks of first principles.**

> **[Try the Live Web App → `whypen.lemmapen.com`](https://whypen.lemmapen.com)** *(Free daily pool · Zero install · Local-first)*

An open-source, local-first AI thinking companion built on the human-agency philosophy of **[LemmaPen](https://lemmapen.com)**.

---

## Why WhyPen?

Most AI tools fall into one of two traps:
- **Chatbots** scatter your curiosity across disposable threads that you never revisit.
- **Overbearing AI tutors** hijack your pace and quiz you like a rigid classroom.

**WhyPen keeps human agency in the driver's seat — while turning everyday curiosity into structured, portable knowledge:**

1. **Direct Answer First, Principles on Demand**: Ask anything — from cooking (*"Why does fish skin stick to the pan?"*) to economics (*"Why do viral restaurants have long lines yet close within a year?"*). Get a crisp 3-line answer immediately, plus 2–4 clickable **Principle Lenses** so you decide which ideas to unfold.
2. **Voluntary Probing, Zero Lecturing**: Beneath any principle block, open the inline drawer for follow-up questions or click optional nudges: **Analogy & Counterexample**, **Cross-Domain Transfer**, or **Explain in My Own Words** (voluntary Feynman check).
3. **Your Own Thoughts Stay Honest & Center Stage**: Crystallize principles into living **Handbooks** with multi-level chapter trees, focused article-by-article reading, inline editing, and your own plain-language takeaways highlighted only when you write them.
4. **Cross-Question Synthesis**: New questions automatically surface related principles you already saved — turning isolated queries into a connected personal library of mental models.
5. **100% Local-First & Portable**: Stored as clean Markdown (`.md`) on your own device, with 1-click export & cross-handbook merging into **self-contained interactive `.html` ebooks**, **print-ready `.pdf`**, **pure `.md`**, and **high-DPI `.png` thinking cards**.

---

## Quick Start

### Option 1: Live Web App (Zero Install, Runs in Your Browser)
Open **[https://whypen.lemmapen.com](https://whypen.lemmapen.com)** directly — no download or command line required.
- Includes a daily free trial pool after quick email sign-in, plus OpenRouter OAuth (`$0` free models), BYO API keys, Local Ollama, and Native Local CLI Helper.
- **Zero-config Cloud Credits (optional)**: sign in with email to try the daily free Cloudflare Workers AI pool, or top up one-time credit packs that never expire (shared with LemmaPen).
- **Bring Your Own AI**: supports 2-click **OpenRouter OAuth PKCE** (`$0` free-tier models available), **OpenAI-compatible APIs**, **Google Gemini API**, or offline **Local Ollama** with automatic model detection.
- Supports direct local folder `.md` sync in Chromium browsers (Chrome / Edge).

### Option 2: Native Local Helper (Zero Node.js · Zero Terminal — For Local AI CLIs)
Already subscribe to **Claude Code**, **OpenAI Codex CLI**, **Gemini CLI**, or **Antigravity (`agy`)**? Download the standalone native helper from **[Releases](https://github.com/LemmaPen/WhyPen/releases/latest)** — **no Node.js and no terminal required**:
- **macOS (Apple Silicon & Intel Universal)**: Download `WhyPen-Helper-mac-universal.zip`, unzip, and right-click `WhyPen-Helper.app` → **Open**.
- **Windows (64-bit)**: Download `WhyPen-Helper-win-x64.exe` and double-click to start silently in the background.
- Automatically opens WhyPen locally at `http://127.0.0.1:3876`, detects installed local CLIs with **zero API keys**, and saves real Markdown handbooks directly into `~/WhyPen-Notebooks`.

### Option 3: Terminal / Self-Host (`npx github:LemmaPen/WhyPen`)
Requires Node.js 18+ (zero external npm dependencies):

```bash
npx github:LemmaPen/WhyPen
# or from a local clone:
node ./bridge/server.mjs
```

Automatically detects locally installed AI CLIs and saves clean Markdown handbooks into `~/WhyPen-Notebooks` (customizable via `--dir`).

To self-host the optional metered credits backend on Cloudflare Workers + D1, see [credits-worker/README.md](./credits-worker/README.md).

---

## Architecture & Design

Read [DESIGN.md](./DESIGN.md) for the product philosophy, interaction loop, security boundaries, and local-first architecture.

---

## Need Research-Grade PDF, LaTeX & Collaborative Writing?

**WhyPen** is the open-source everyday edition of our thinking-companion philosophy.  
If you read technical PDFs, draft LaTeX papers or lecture notes, need visual math diffs, local TeX compilation, and end-to-end encrypted real-time collaboration, explore **[LemmaPen](https://lemmapen.com)**.

---

## License

MIT — see [LICENSE](./LICENSE).
