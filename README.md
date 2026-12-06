# KomenSen

**KomenSen** — a student bill-splitting and budget tracker. Built with Next.js 16 (App Router) and React 19, written in JSX and linted with oxlint.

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
| `npm run test:rules` | Security-rules tests (Firestore emulator; auto-skips without it) |
| `npm run migrate:receipts` | Additive receipt-schema migration (dry-run; `--apply` to write) |

Requires Node.js **20.9 or newer** (Next.js 16 requirement).

## Receipt OCR (PaddleOCR sidecar)

Receipt scanning uses a self-hosted [ppu-paddle-ocr](https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr)
REST service. The browser never talks to it directly — it uploads images to
`/api/ocr` (a server-side Next.js route) which holds the credentials:

```bash
cp .env.example .env.local   # then edit values
docker compose up -d         # starts the OCR sidecar on 127.0.0.1:8090
npm run dev
```

`docker-compose.yml` binds the sidecar to localhost and sets a shared
`OCR_SECRET_KEY`; the app reads `OCR_SERVICE_URL` / `OCR_SECRET_KEY` from
`.env.local` (git-ignored). Blurry or unreadable receipts fall back to retry
or manual entry in the app.

## Deploy on Vercel

This project uses the standard Next.js build, so Vercel needs no `vercel.json`:

1. Push the repository to GitHub/GitLab/Bitbucket.
2. In Vercel, **Add New → Project** and import the repo. The framework is
   detected as Next.js; keep the default build command (`npm run build`) and
   output settings.
3. Deploy. No environment variables are required — the Firebase web config is
   committed in `src/lib/firebase.js`, and account/group state lives in Cloud
   Firestore.

### Firestore security rules

The rules in `firestore.rules` must be published to the Firebase project
(`selfduit`) whenever they change. A client talking to an older rule set fails
with `Missing or insufficient permissions.`

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --project selfduit
```

You can also paste `firestore.rules` into Firebase Console → Firestore
Database → Rules and publish.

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

Unit tests are run with Vitest (`npm test`), configured in `vitest.config.mjs` with jsdom and Testing Library. Playwright is installed for browser tests but has no config or suite yet. State is stored in Cloud Firestore and the Firebase web config is committed in `src/lib/firebase.js`, so no environment variables are required.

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
