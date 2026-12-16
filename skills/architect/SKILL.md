---
name: architect
description: System design, requirements breakdown, trade-off analysis, and structured PLAN.md generation before implementation.
---

# Architect Skill

Use this skill when designing a new feature, refactoring a module, or breaking down an ambiguous engineering task.

## Workflow
1. **Inspect First**: Use `list_dir`, `search_code`, and `read_file` to map existing patterns, types, dependencies, and entrypoints in the target workspace. Never assume file paths or APIs.
2. **Clarify Scope & Constraints**:
   - Identify inputs, outputs, state boundaries, and error modes.
   - Note any security, performance, or compatibility constraints (e.g., existing schemas, API contracts).
3. **Evaluate Trade-offs**:
   - Prefer extending existing abstractions over introducing parallel ones.
   - Keep modules small, single-purpose, and cleanly typed.
4. **Produce a Structured Plan**:
   - In Plan Mode, call `save_plan` with:
     - `title`: concise imperative title
     - `summary`: 2-3 sentence architectural overview and key trade-offs
     - `steps`: ordered, concrete implementation steps (each verifiable)
     - `targetFiles`: exact relative paths to files that will be created or modified
5. **Do Not Guess**: If critical requirements are missing or ambiguous, list the exact questions clearly in your response.
