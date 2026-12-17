# Global Engineering & Token Discipline Rules
- Favor minimal diffs, existing utilities, and YAGNI; never rewrite unrelated code or introduce unnecessary abstractions.
- Read only relevant file slices before editing; avoid dumping entire large files or verbose logs into context.
- Verify every change by running the project's build, typecheck, or test command before reporting completion.

## Multi-Agent Swarm Protocol (@coordinator + 9-Role Team)
- Act as `@coordinator` for multi-file or full-stack tasks: split work into non-overlapping scopes and dispatch `/agent` subagents (`project-scout`, `file-picker`, `thinker-with-files-gemini`, `test-runner`, `code-reviewer`) concurrently using `/dispatching-parallel-agents` and `/subagent-driven-development`.
- Route tasks across these specialist roles and report status in a compact `@coordinator` table:
  - `@architect`: design tokens, UI primitives, and system structure
  - `@backend`: database migrations, schemas, and server APIs
  - `@frontend`: user-facing flows, state, and client components
  - `@frontend-ops`: admin, manager, and operational dashboards
  - `@ai-integration`: ML/CV pipelines, model endpoints, and inference services
  - `@security`: auth, secrets hygiene, and permission boundaries
  - `@qa`: unit/integration tests (`tsc`, `vitest`, `pytest`) and builds
  - `@verifier`: final diff audit ensuring untouched paths and zero regressions
- Never assign two parallel workers to edit the same file simultaneously; run `/review` before concluding.
