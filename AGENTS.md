# AGENTS.md

Project instructions for coding agents working in this repository.

## Skill policy (mandatory)

1. **Inventory before acting.** Read the skill names and descriptions in `.agents/skills/` at the start of any non-trivial task. Load the matching skill with the `skill` tool before planning or writing code.
2. **Project skills win.** Skills installed in this repo (`.agents/skills/`) take precedence over globally installed skills (`~/.agents/skills/`, `~/.config/opencode/skills/`). If the same skill ID exists in both places, use the project copy. If a global skill covers the same purpose, prefer the project equivalent unless it is clearly a poorer fit — and say why.
3. **Global skills are the fallback.** Use a global skill only when no project skill covers the task. Never silently swap a pinned project skill for a global one; report the drift instead.
4. **Be explicit.** When a skill is used, name it in the response. When none applies, say so instead of improvising a workflow that a skill already defines.
5. **No unsolicited skill changes.** Do not install, upgrade or remove skills without asking. `skills-lock.json` is the source of truth; restore with `npx skills experimental_install`.

## Skills pinned in this project

| Skill | Source | Use when |
| --- | --- | --- |
| `brainstorming` | `obra/superpowers` | Before any creative work: features, components, behaviour changes, plans |
| `writing-plans` | `obra/superpowers` | Turning a spec or requirements into a multi-step implementation plan |
| `test-driven-development` | `obra/superpowers` | Implementing any feature or bugfix — write the failing test first, then make it pass |
| `verification-before-completion` | `obra/superpowers` | Before claiming work is done, fixed or passing |
| `requesting-code-review` | `obra/superpowers` | Before merging or handing off a major change |
| `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | Designing, building or reviewing any interface — pages, components, design systems, accessibility, responsive layout, typography, colour |
| `vercel-react-native-skills` | `vercel-labs/agent-skills` | React Native/Expo performance, list rendering, animation, native modules |
| `expo-native-ui` | `expo/skills` | Expo screens, Apple HIG styling, native controls, SF Symbols, gradients, responsive layout |
| `eas-app-stores` | `expo/skills` | EAS build/submit, `eas.json`, signing, versioning, App Store / Play Store metadata |
| `eas-update` | `expo/skills` | EAS Update / OTA channels, runtime versions, update debugging |

The four React Native/Expo skills only apply to an actual mobile target. This repository is a **web** app today — do not apply mobile-only guidance here unless the task explicitly adds React Native or Expo.

## Stack facts

- Next.js 16 (App Router) + React 19, JSX only (no TypeScript).
- Lint with `npm run lint` (oxlint). Build with `npm run build`.
- **Vitest is configured** for unit tests: `npm test` (single run) or `npm run test:watch`. Tests live beside the code as `src/**/*.test.{js,jsx}`; jsdom and Testing Library are set up in `vitest.setup.js`. Playwright is installed for browser tests but has no config or suite yet.
- Do not claim TDD compliance or "tests pass" without the actual `npm test` output.
- UI lives in `src/app/` with a tab-per-screen layout; shared logic in `src/lib/`.

## Working agreement

- Follow the pinned workflow: brainstorm → plan → implement → verify → review.
- Every completion claim needs fresh command output as evidence; quote the command and result.
- Keep changes consistent with existing file layout, naming and JSX style.
- Report files created or modified at the end of a task.

## Discovery commands

```bash
npx skills ls        # project skills
npx skills ls -g     # global skills
npx skills list -a opencode --json
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
