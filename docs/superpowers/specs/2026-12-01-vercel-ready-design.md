# Vercel readiness — design

Date: 2026-12-01
Status: approved (scope chosen by the user)

## Intent

Make SelfDuit deployable on Vercel with a clean production build, correct runtime
behaviour for a client-side localStorage app, and documented deploy steps — without
redesigning the UI.

## What exists today

- Next.js 16 App Router + React 19, JSX only, no TypeScript.
- Single client-rendered route (`/`) with tab UI; all state in `localStorage`.
- `npm run build` succeeds and prerenders `/` and `/_not-found`.
- No `next.config`, no environment variables, no backend.
- `.next/` is committed to git despite being listed in `.gitignore`.
- `useState(load)` in `src/app/page.jsx` reads `localStorage` during the first client
  render while the server renders seed data, so returning users (and any build whose
  date differs from visit day) can hit a hydration mismatch.
- `update()` in `page.jsx` does not call `save()`, so edits are not persisted.

## Approaches considered

1. **Static export** (`output: 'export'`) — smallest hosting surface, but loses
   Next.js features later and is unnecessary for Vercel. Rejected.
2. **Zero-config deploy, docs only** — works today, but leaves the hydration bug and
   committed build output. Rejected as incomplete.
3. **Zero-config Vercel deploy + small hardening (chosen)** — keep the standard
   Next.js build, add Node engine metadata, security headers, icon/URL metadata,
   fix the hydration gap, and clean git. Vercel auto-detects the framework, so no
   `vercel.json` is required.

## Changes

- `package.json`: `engines.node >= 20.9.0` (Next.js 16 minimum).
- `next.config.mjs`: `poweredByHeader: false` plus baseline security headers
  (nosniff, referrer policy, frame options, permissions policy).
- `src/app/layout.jsx`: `metadataBase` from `VERCEL_PROJECT_PRODUCTION_URL`
  (localhost fallback), favicon icon, Open Graph basics, theme colour viewport.
- `src/app/page.jsx`: render a stable shell until mounted, then `load()` stored
  state in an effect; persist every `update()` via `save()`. Removes server/client
  divergence.
- `src/lib/store.js`: unchanged — its existing `typeof window` guard stays as a safety net.
- `.gitignore`: add `.vercel`; untrack `.next/` from the git index.
- `README.md`: add a Vercel deployment section.

## Non-goals

- No UI/visual redesign, no new routes, no tests (no runner configured), no
  database or auth, no custom domain configuration.

## Constraints

- JSX only, oxlint clean, `npm run build` must pass.
- No environment variables required to deploy.
