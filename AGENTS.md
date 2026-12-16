# AGENTS.md — Forge Agent Repository Conventions

## Repository Layout
- `/server` — Node.js + Express + TypeScript backend (`127.0.0.1:3002`)
  - `src/providers.ts` — OpenAI-compatible provider catalog & key validation
  - `src/router.ts` — `SmartModelRouter` (role routing, `supportsTools` filtering, cooldown failover)
  - `src/keystore.ts` — AES-256-GCM local credential store (`.forge/keys.enc.json`)
  - `src/guardrails/` — `workspace.ts` (`resolveSafePath`) and `agentignore.ts`
  - `src/tools/` — Mode-gated tool registry (`registry.ts`), `readTools.ts`, `writeTools.ts`, `planStore.ts`
  - `src/core/` — `loop.ts` (Plan -> Act -> Observe SSE loop) and `skills.ts` (`SKILL.md` loader)
  - `src/telemetry/tracer.ts` — JSONL run tracer (`.forge/traces/<runId>.jsonl`)
- `/web` — React + Vite + Tailwind + Lucide 3-pane UI (`:5173`, proxies `/api` to `:3002`)
- `/skills` — Built-in `SKILL.md` definitions (`architect`, `security-audit`, `verify-and-fix`)
- `/evals` — 5-fixture deterministic benchmark harness (`runner.ts` + `fixtures/`)

## Verification Commands
Always run after edits:
- `npm run typecheck` (runs `tsc --noEmit` on `/server`, `/web`, and `/evals`)
- `npm run build:server`
- `npm run build:web`

## Engineering & Security Invariants
1. **Never weaken mode gating:** Plan Mode (`plan`) must only expose read-only tools + `save_plan` + `load_skill`. Write/exec tools (`apply_diff`, `create_file`, `run_command`) belong exclusively to Build Mode (`build`) in `server/src/tools/registry.ts`.
2. **Never bypass `resolveSafePath`:** All workspace file operations must go through `resolveSafePath` and respect `.agentignore`.
3. **Never leak secrets:** Keep `.forge/` and `.env*` untracked, sanitize upstream errors with `sanitizeErrorMessage`, and keep `buildSafeCommandEnv()` stripped of sensitive host env vars.
4. **ESM imports in `/server` & `/evals`:** Use `.js` extensions on relative TypeScript imports (`NodeNext` module resolution).
