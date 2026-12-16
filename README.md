# Agent Brukk

A local-first, full-stack AI coding agent built with **Node.js + TypeScript** (`/server`) and **React + Vite + Tailwind** (`/web`).

Agent Brukk features a multi-provider auto-switching router for free-tier & local LLMs, a strict mode-gated tool registry (**Plan Mode** vs. **Build Mode**), an Antigravity / Claude Code-compatible `SKILL.md` progressive-disclosure engine, and step-level JSONL telemetry.

---

## Workspace Preview

![Agent Brukk — Plan Mode (Read-only)](docs/plan-mode.png)

![Agent Brukk — Build Mode (Write + Exec)](docs/build-mode.png)

---

## Architecture

```mermaid
flowchart LR
  subgraph Web["3-Pane Workspace UI (/web :5173)"]
    LP["Left Pane: Workspace, Mode Toggle, Files, Skills"]
    CP["Center Pane: SSE Stream, Diffs, Approve & Build"]
    RP["Right Pane: PLAN.md, Terminal, Router & JSONL Traces"]
  end

  subgraph Server["Local API Server (/server 127.0.0.1:3002)"]
    API["Express + Zod REST & SSE (/api/agent/run)"]
    LOOP["Agent Control Loop (Plan -> Act -> Observe)"]
    REG["Mode-Gated Tool Registry (plan vs build)"]
    GRD["Guardrails: resolveSafePath + .agentignore"]
    SKL["SKILL.md Loader (built-in / global / project)"]
    TRC["JSONL Tracer (.forge/traces/*.jsonl)"]
    RTR["SmartModelRouter (429/402/503/401 Failover)"]
    KEY["AES-256-GCM Keystore (.forge/keys.enc.json)"]
  end

  subgraph Providers["OpenAI-Compatible Providers"]
    G["Google AI Studio"]
    Q["Groq"]
    O["OpenRouter (Free)"]
    N["NVIDIA NIM"]
    L["Ollama (Local)"]
  end

  Web -->|HTTP / SSE| API
  API --> LOOP
  LOOP --> REG
  LOOP --> SKL
  LOOP --> TRC
  LOOP --> RTR
  REG --> GRD
  RTR --> KEY
  RTR --> Providers
```

---

## Security Model

- **Encrypted Local Key Store:** Provider API keys are encrypted at rest using AES-256-GCM in `.forge/keys.enc.json` with a locally generated `.forge/master.key` (`0600`). Both `.forge/` and `.env*` are gitignored.
- **Loopback-Only Server:** Express binds explicitly to `127.0.0.1:3002` with `x-powered-by` disabled, strict CORS (`http://localhost:5173`, `http://127.0.0.1:5173`), and Zod request validation.
- **Path-Traversal & Symlink Guardrails:** Every file tool resolves paths via `resolveSafePath`, rejecting `..`, absolute escapes, and symbolic links (including broken symlinks).
- **Mandatory `.agentignore`:** Always blocks `.env*`, `.forge/`, `google-services.json`, `*.pem`, `*.key`, `node_modules/`, and `.git/`.
- **Sandboxed Command Execution:** `run_command` strips sensitive host environment variables, enforces a 30s timeout, caps `stdout`/`stderr` at 16KB, and aborts on client disconnect.
- **Mode & Skill Trust Boundaries:** Read vs. write/exec tools are enforced at the tool-registry level (`registry.ts`). Project-level `.agents/skills/` are size-capped (64KB) and injected as untrusted workspace guidance.

---

## Quickstart

### 1. Install Dependencies
```bash
npm --prefix server install
npm --prefix web install
```

### 2. Start Backend & Frontend
```bash
# Terminal 1: API server on http://127.0.0.1:3002
npm run dev:server

# Terminal 2: Vite UI on http://localhost:5173
npm run dev:web
```

### 3. Configure Free API Keys
Open **Model Settings** in the top bar and add one or more keys (Google AI Studio, Groq, OpenRouter Free, NVIDIA NIM) or connect a local **Ollama** instance.

### 4. Typecheck & Build
```bash
npm run typecheck
npm run build:server
npm run build:web
```

### 5. Run Permanently in Background (Windows)
Register Agent Brukk as a silent Windows Scheduled Task (`AgentBrukkServer`, no admin elevation required) so the installed PWA desktop icon works anytime without opening a terminal:

```powershell
# Install & start background server (builds if needed and verifies :3002/api/health)
powershell -ExecutionPolicy Bypass -File scripts\Install-Agent-Brukk-Service.ps1

# Stop & remove background server
powershell -ExecutionPolicy Bypass -File scripts\Uninstall-Agent-Brukk-Service.ps1
```

---

### Agent Brukk Eval Results

Run the 5-fixture coding benchmark against your configured models:

```bash
npm run eval
```

| Fixture | Pass | Read-First | Verify-After | Steps | Latency | Failovers |
|---|---|---|---|---|---|---|
| `01-fix-bug` | PASS | Yes | Yes | 6 | 12708ms | 4 |
| `02-edge-case` | PASS | Yes | Yes | 4 | 5897ms | 0 |
| `03-type-error` | PASS | Yes | Yes | 12 | 37964ms | 9 |
| `04-write-test` | PASS | Yes | Yes | 8 | 21382ms | 4 |
| `05-refactor` | PASS | Yes | Yes | 4 | 8187ms | 0 |

**Score:** 5/5 passed (100% tool-call discipline, 17 live free-tier failovers recovered)
