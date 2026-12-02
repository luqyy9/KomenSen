# KomenSen

**SelfDuit** — a student bill-splitting and budget tracker. Built with Next.js 16 (App Router) and React 19, written in JSX and linted with oxlint.

## Getting started

```bash
npm ci          # install exact locked versions
npm run dev     # http://localhost:3000
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | Run oxlint |
| `npm test` | Run the Vitest unit suite once |
| `npm run test:watch` | Re-run tests on change |

Requires Node.js **20.9 or newer** (Next.js 16 requirement).

## Deploy on Vercel

This project uses the standard Next.js build, so Vercel needs no `vercel.json`:

1. Push the repository to GitHub/GitLab/Bitbucket.
2. In Vercel, **Add New → Project** and import the repo. The framework is
   detected as Next.js; keep the default build command (`npm run build`) and
   output settings.
3. Deploy. No environment variables are required — all state lives in the
   browser's `localStorage`, and there is no database or API.

`engines.node` in `package.json` sets the minimum runtime. To deploy from the
CLI instead: `npx vercel` (preview) or `npx vercel --prod`.

## Project structure

```
src/app/           # App Router entry: layout, page, global styles
src/app/tabs/      # One component per screen: Home, Receipt, Bills, Settle, MoneyTab
src/lib/           # Shared state and money helpers
.agents/skills/    # Agent skills pinned for this repo
AGENTS.md          # Agent instructions, including the skill-precedence policy
```

Unit tests are run with Vitest (`npm test`), configured in `vitest.config.mjs` with jsdom and Testing Library. Playwright is installed for browser tests but has no config or suite yet. State is kept client-side, so no environment variables or backend services are required.

## Agent skills: Mobile App Development workflow

Based on the [Mobile App Development workflow](https://agenticskills.io/workflows/mobile-app-development) from AgenticSkills.
Skills live in `.agents/skills/` and are pinned in `skills-lock.json`; restore them with `npx skills experimental_install`.

| Skill | Source | Workflow component |
| --- | --- | --- |
| `vercel-react-native-skills` | `vercel-labs/agent-skills` | React Native best practices |
| `expo-native-ui` | `expo/skills` | Expo app design (upstream name for `building-native-ui`) |
| `eas-app-stores` | `expo/skills` | Expo deployment: store builds & submissions |
| `eas-update` | `expo/skills` | Expo deployment: OTA updates |
| `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | Mobile-first UI/UX patterns |
| `brainstorming`, `writing-plans`, `test-driven-development`, `verification-before-completion`, `requesting-code-review` | `obra/superpowers` | Development workflow |

`AGENTS.md` holds the binding policy: project skills in `.agents/skills/` take precedence over globally installed skills. Run `npx skills ls` to list what is installed here.
