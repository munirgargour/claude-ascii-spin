# CHANGELOG

Append-only, newest-first. Every atlas run appends what it did or changed
here so the project has a durable audit trail.

## Template

Each entry uses this shape:

```
## YYYY-MM-DD - <skill> - <one-line summary>
- What changed (file:line or artifact path)
- Evidence (command run + result, or link to evidence capture)
- Verdict (pass/fail/in-progress)
```

## Entries

<!-- Newest entries go at the top. atlas-the onboard mode scaffolds this file;
     subsequent atlas skills append to it. -->

## 2026-12-03 - atlas-audit architecture - mapped modules, runtime flow and render pipeline
- Added docs/architecture/overview.md (module table, dependency graph, event flow, render pipeline, duplication check, test coverage), mapped at a90e1b0
- Evidence: source read in full for register.tsx and configs; shapes.ts builders and extrude/extrudeParts compared by atlas:explorer (verdict: not duplicated)
- Verdict: pass (docs only; not committed)

## 2026-12-03 - tooling - claude-mem removed
- Uninstalled plugin and marketplace; deleted its data, launcher, user PATH entry, plugin cache and npx cache. uv left installed
- Evidence: those folders no longer exist, plugin list has no claude-mem, port 37789 not responding
- Verdict: pass (not re-checked after a restart)

## 2026-12-03 - tooling - claude-mem stopped and disabled
- User did not want it using their Claude login or reading prompts; local data in ~/.claude-mem kept
- Evidence: no claude-mem processes after 20s, port 37789 not responding, enabledPlugins false
- Verdict: pass (not re-checked after a restart)

## 2026-12-03 - tooling - Node 22.15.0 to 24.22.3, claude-mem packages installed
- `winget install OpenJS.NodeJS.24 --location K:\nodejs`; `bun install --production` in the claude-mem 17.2.1 plugin cache (91 packages)
- Evidence: K:\nodejs\node.exe reports v24.22.3; sharp, zod, shell-quote, better-auth import; three MCP servers connect
- Verdict: in-progress (not verified in a restarted session)

## 2026-12-03 - atlas-setup install - installed claude-mem, context-mode, ponytail, lean-ctx
- Record: .atlas/decisions/2026-12-03_tooling-activation.md
- Evidence: `claude mcp list` shows claude-mem, context-mode and lean-ctx connected; `claude plugin list` shows ponytail enabled
- Verdict: in-progress (not verified in a restarted session)

## 2026-12-03 - atlas-setup - scaffolded docs/ and .atlas/, fixed seeded .gitignore
- Added missing docs/ and .atlas/ files, root AGENTS.md and CLAUDE.md, and .gitignore
- .gitignore: allowlisted .claude-plugin/, hooks/, tests/, types/, tsconfig.json; re-excluded secrets after the allowlist
- Evidence: `git check-ignore -q --no-index` shows hooks/new.ts and tests/new.test.tsx not ignored; .env, hooks/.env, hooks/x.pem ignored
- Verdict: pass (nothing committed)