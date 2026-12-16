---
name: verify-and-fix
description: Auto-detects project stack (Node/Vite, Flutter, Python, Rust) and runs typecheck, lint, and build via run_command until green.
---

# Verify and Fix Skill

Use this skill in Build Mode to verify that changes compile, pass static analysis/linting, and build cleanly.

## Workflow
1. **Detect Stack**:
   - Use `list_dir` at `.` (and `read_file` on `package.json`, `pubspec.yaml`, `pyproject.toml`, or `Cargo.toml`) to identify the project stack and available scripts.
2. **Run Verification Commands** (via `run_command`):
   - **Node / TypeScript / Vite**: `npm run typecheck`, `npm run lint`, `npm run build` (or `npx tsc --noEmit` if no script is defined).
   - **Flutter / Dart**: `dart analyze`, `flutter test`, `flutter build`.
   - **Python**: `pytest`, `ruff check .` / `mypy .`.
   - **Rust**: `cargo check`, `cargo test`, `cargo clippy`.
3. **Iterate Until Green**:
   - Read the exact error line and file reported by the command.
   - Inspect the file with `read_file` and apply a surgical fix with `apply_diff`.
   - Re-run the failing check to confirm 0 errors.
4. **Report**:
   - Only report checks as passing after running them following your final edit and observing exit code `0`.
