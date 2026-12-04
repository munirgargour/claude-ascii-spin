# AGENTS.md

How this project works: architecture, conventions, and the commands an agent
or developer needs to operate it. atlas-setup seeds this file; later atlas
skills (atlas-audit, atlas-setup, atlas-orchestrate) enrich it as they
discover the real stack.

## Stack

<!-- Filled in by atlas-setup after stack detection. -->
- Language(s): <unknown until first scan>
- Framework(s): <unknown until first scan>
- Package manager: <unknown until first scan>
- Test runner: <unknown until first scan>

## Architecture

<!-- Filled in by atlas-audit after the first architecture map. -->
- Entry points: <unknown>
- Boundaries: <unknown>
- Key modules: <unknown>

## Conventions

- The single source of truth lives under `docs/`.
- Every claim cites file:line.
- Every completion carries its evidence in the same message.
- The `.atlas/.run/` directory is ephemeral and gitignored.

## Commands

<!-- Filled in by atlas-setup. -->
- Build: <unknown>
- Test: <unknown>
- Lint: <unknown>
- Run: <unknown>

<!-- atlas-tooling -->
## Tool Routing

Minimum tooling bar for this project, wired by atlas-setup. Do not read/grep
source or shell out for things these tools already do:

- **claude-mem** -- cross-session memory. Search it before re-discovering
  something a prior session already worked out.
- **context-mode** -- context-window protection for noisy output (build/test
  logs, large command output, web fetches). Route anything over ~20 lines
  through it instead of raw shell into context.
- **lean-ctx** -- code navigation for this tree: `ctx_compose` to orient,
  `ctx_search` and `ctx_read` (signatures/map modes) for definitions and
  references, plus shaped file/tree access, search, and edits on everything
  else (prose, config, markdown). Native Read/Grep on source is a fallback
  only when lean-ctx is unreachable, never a first choice.
- **ponytail** -- simplicity discipline; keep changes minimal and avoid
  speculative abstraction.

Run `atlas-doctor` to check whether this project's tooling is actually
wired (`context-tooling` check) and whether it is doing its job (session
cache-hit ratio, per-tool error rate).
<!-- /atlas-tooling -->
