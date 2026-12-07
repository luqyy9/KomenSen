# Critical Accounting & Security Fixes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the seven critical flaws found in the 2026-12-07 app review: broken build, stale failing test, settlement accounting corruption, non-admins unable to leave a house, unsafe counters rule, unauthenticated `/api/ocr`, and stale user-profile state.

**Architecture:** The settlement model becomes "ledger + executed payments": `balances()` stays (posted receipts/bills net of *confirmed* payments), displayed transfers are recomputed greedily from that net, and only *open* (paid-but-unconfirmed) settlement records matching a transfer's pair **and amount** may mark it pending. Profile provisioning reserves the user counter *inside* the same transaction that writes the profile. Rules gain a `selfLeave()` path and increment-only counters. `/api/ocr` verifies Firebase ID tokens against Google's public JWKS. `page.refresh()` re-fetches the profile so income/personal-spend edits render immediately.

**Tech Stack:** Next.js 16 (App Router) + React 19, JSX only (no TypeScript), Firestore web SDK, Firestore rules v2 + emulator tests, Vitest + Testing Library (jsdom), oxlint, `jose` (new dependency).

**Spec:** The full review (all findings, file/line references, and the approved scope decisions) lives in the agent session of 2026-12-07. Approved scope: critical items 1–7 only; settlement fix = deeper redesign; rules deploy after tests pass; branch `fix/critical-accounting-and-security`.

## Global Constraints

- JSX only — no TypeScript files or syntax.
- All money is whole sen (integers). Never floats for stored amounts.
- Every task ends with `npm test`, `npm run lint`, **and `npm run build`** passing (user instruction: verify the build after each fix).
- Conventional commit messages (`fix:`, `test:`, `feat:` …), one commit per task.
- Unit tests live beside code as `src/**/*.test.{js,jsx}`; rules tests in `tests/rules/` (run separately, auto-skip without emulator).
- Before editing Next.js-specific code (API route), read the relevant guide in `node_modules/next/dist/docs/` (repo AGENTS.md rule).
- `firestore.rules` changes must be deployable — no rule syntax the emulator rejects.
- Do not refactor beyond the task's files; keep naming/style consistent with each file.

## Review Focus

1. **New debt after a confirmed settlement must NOT show as settled** — the exact corruption: settle RM50, post a new receipt, a new RM30 transfer appears and must be actionable, not disabled. → Task 1 test `shows a new transfer after an earlier confirmed settlement`.
2. **A stale open record (wrong amount) must not mark a different transfer as paid**, and re-marking replaces it. → Task 1 test (mismatch ignored) + Task 2 test (pair records replaced on mark).
3. **Non-admin leave**: allowed for self, denied when removing others, denied for the last admin of a multi-member house, allowed when leaving alone. → Task 5 rules tests.
4. **Counter tampering**: arbitrary value write, reset-to-old-value, and delete must all be denied; +1 increment and create-with-1 must be allowed. → Task 6 rules tests.
5. **OCR without a valid token → 401**; expired or wrong-audience token → 401; valid token passes through to the existing sidecar logic. → Task 7 tests (token-verify unit + route 401).
6. **Profile edits render immediately**: `getProfile` merges public + private docs; `refresh()` updates `me`. → Task 8 tests.

---

### Task 0 (session setup — done by the coordinator, not a subagent)

- [ ] Create branch `fix/critical-accounting-and-security` from `dev`.
- [ ] `npm ci` to restore `recharts` (declared in lockfile, missing from `node_modules`); verify `npm run build` passes before any code changes.

### Task 1: Settlement model — pure helpers

**Files:**
- Modify: `src/lib/store.js:316-327` (rewrite `houseTransfers`, add `openSettlements`)
- Test: `src/lib/money-analytics.test.js` (extend `describe('houseTransfers')`, lines 168-186)

**Interfaces:**
- Produces: `openSettlements(group) -> Array` of settlement records with `paidByDebtor === true && confirmedByCreditor === false`.
- Produces: `houseTransfers(group) -> [{ from, to, amountSen, paidByDebtor, confirmedByCreditor }]` — greedy transfers from `balances(group)` (unchanged semantics: ledger + confirmed payments); `paidByDebtor` is true only when an **open** record matches the transfer's `from`, `to` **and `amountSen`**; `confirmedByCreditor` is false by construction (confirmed payments never appear as transfers).

**Semantics to document in a comment above `houseTransfers`:** a settlement record is a real-world payment; once confirmed it is applied in `balances()` and its transfer disappears; an open record is a claim awaiting creditor confirmation; if balances changed so no transfer matches the record, the claim is stale and simply not shown.

- [ ] **Step 1: Write the failing tests** — in `money-analytics.test.js`, inside/next to the existing `houseTransfers` describe, add:
  - `shows a new transfer after an earlier confirmed settlement`: bill `b1` (b owes a 5000) + confirmed settlement `{from:'b',to:'a',amountSen:5000,paid:true,confirmed:true}` + a second bill `b2` making b owe a 3000 more → `houseTransfers(g)` returns exactly `[{from:'b',to:'a',amountSen:3000,paidByDebtor:false,confirmedByCreditor:false}]`.
  - `ignores a stale open settlement whose amount no longer matches`: open record `{from:'b',to:'a',amountSen:5000,paid:true,confirmed:false}` but current transfer is 3000 → flags false.
  - keep the two existing tests passing (the pending-record test at line 169 and the square-house test at line 183) — they encode the new semantics already.
- [ ] **Step 2: Run** `npx vitest run src/lib/money-analytics.test.js` — expect the two new tests to FAIL (old code matches by pair only, so flags come back true).
- [ ] **Step 3: Implement** in `store.js`: `export function openSettlements(group)` (filter `group.settlements || []`), rewrite `houseTransfers` per the Interfaces block.
- [ ] **Step 4: Run** `npx vitest run src/lib/money-analytics.test.js` — all pass.
- [ ] **Step 5:** `npm test && npm run lint && npm run build` — all pass.
- [ ] **Step 6: Commit** `fix: match settlement flags by pair and amount, not pair alone`

### Task 2: Settlement actions in the data layer

**Files:**
- Modify: `src/lib/db.js` (add two functions near the groups section)
- Test: `src/lib/db.test.js` (extend — the existing firestore mock scaffold at lines 3-69 is reusable)

**Interfaces:**
- Consumes: `db.getGroup(groupId)`, `db.saveGroup(group)` (existing).
- Produces: `async markTransferPaid(groupId, transfer) -> { error?: string }` — reads the group fresh, **removes every settlement record for the (from, to) pair**, appends `{ id: db.uid('s_'), from, to, amountSen: transfer.amountSen, paidByDebtor: true, confirmedByCreditor: false }`, saves, returns `{}`.
- Produces: `async confirmTransfer(groupId, transfer) -> { error?: string }` — reads fresh, finds the record matching `from`, `to`, `amountSen`, `paidByDebtor && !confirmedByCreditor`; if none, returns `{ error: 'This transfer changed — nothing to confirm.' }`; else sets `confirmedByCreditor = true`, saves, returns `{}`.

- [ ] **Step 1: Write failing tests** in `db.test.js` (reuse the hoisted `firestoreState` mock; seed `firestoreState.docs.set('groups/g1', {...})` with a two-member group — copy the shape from `tests/rules/firestore.rules.test.js` `seedGroup()`):
  - `markTransferPaid replaces stale pair records with the current amount`: seed a group whose `settlements` contains `{from:'b',to:'a',amountSen:9999,paid:true,confirmed:false}`; call `markTransferPaid('g1', {from:'b',to:'a',amountSen:3000})`; read the doc back from `firestoreState.docs`; expect exactly one record for the pair, `{amountSen:3000, paidByDebtor:true, confirmedByCreditor:false}`.
  - `confirmTransfer confirms a matching open record`: seed the record; call `confirmTransfer('g1', {from:'b',to:'a',amountSen:3000})`; expect `confirmedByCreditor === true`.
  - `confirmTransfer reports an error when no matching open record exists`: seed nothing; expect `{ error: expect.any(String) }` and no settlement created.
- [ ] **Step 2: Run** `npx vitest run src/lib/db.test.js` — new tests FAIL (`markTransferPaid is not a function`).
- [ ] **Step 3: Implement** both functions in `db.js` per the Interfaces block.
- [ ] **Step 4: Run** `npx vitest run src/lib/db.test.js` — pass. (The profile-provisioning test may still fail from Task 4's backlog — it is Task 4's job; note it if so.)
- [ ] **Step 5:** `npm test && npm run lint && npm run build`.
- [ ] **Step 6: Commit** `fix: add markTransferPaid/confirmTransfer settlement actions`

### Task 3: Rewire SettleTab and MoneyTab

**Files:**
- Modify: `src/app/tabs/SettleTab.jsx` (replace `getFlag`/`setFlag` plumbing)
- Modify: `src/app/tabs/MoneyTab.jsx:60,91-103` (use shared actions)
- Test: `src/app/tabs/SettleTab.test.jsx` (create)

**Interfaces:**
- Consumes: `houseTransfers` (Task 1), `db.markTransferPaid`, `db.confirmTransfer` (Task 2).
- Produces: SettleTab renders the transfer list from `houseTransfers(group)`; "Mark paid" (enabled when `!t.paidByDebtor`) calls `db.markTransferPaid(group.id, t)`; "Confirm" (enabled when `t.paidByDebtor && !t.confirmedByCreditor`) calls `db.confirmTransfer(group.id, t)`; after either, `refresh()`. MoneyTab's debt cards do the same via the shared db functions (its `setFlag` local helper is deleted).

- [ ] **Step 1: Write the failing component test** `SettleTab.test.jsx` — `vi.mock('../../lib/db.js', ...)` with `getDB: () => ({ users: { a: {name:'A'}, b: {name:'B'} } })`, `markTransferPaid: vi.fn(async () => ({}))`, `confirmTransfer: vi.fn(async () => ({}))`; render `<SettleTab me={{id:'a'}} group={g} bal={{a:5000,b:-5000}} refresh={vi.fn()} />` with a group fixture (two members, empty settlements). Assert: one transfer card "B → A" with RM50.00; the "Mark paid" button enabled; click it → `markTransferPaid` called with `(g.id, {from:'b',to:'a',amountSen:5000})`. Second case: group fixture with open settlement `{from:'b',to:'a',amountSen:5000,paid:true,confirmed:false}` → "Confirm" enabled, "Mark paid" disabled; click Confirm → `confirmTransfer` called. (Follow the style of `src/app/auth/AuthScreen.test.jsx`.)
- [ ] **Step 2: Run** `npx vitest run src/app/tabs/SettleTab.test.jsx` — FAIL (component still calls `db.getGroup`/`saveGroup`).
- [ ] **Step 3: Implement** the SettleTab rewire, then the same substitution in MoneyTab (debt cards only — charts and everything else untouched).
- [ ] **Step 4: Run** `npx vitest run src/app/tabs/SettleTab.test.jsx` — pass.
- [ ] **Step 5:** `npm test && npm run lint && npm run build`.
- [ ] **Step 6: Commit** `fix: settle tabs use amount-matched settlement actions`

### Task 4: Profile provisioning — single transaction + fix stale test

**Files:**
- Modify: `src/lib/db.js:170-256` (`profileByAuthUid`), remove `nextUserId` (lines 91-93)
- Test: `src/lib/db.test.js:82-97` (update expectations)

**Interfaces:**
- Produces: `profileByAuthUid` reserves the user counter **inside** the outer transaction: when a new profile is needed, `tx.get(doc(db,'counters','userNo'))`, `n = (existing value || 0) + 1`, `tx.set(counterRef, { value: n })`, id `= entityId('userNo','U',n)` — no nested `runTransaction` (unsupported by the Firestore SDK). `nextEntityNo`/`nextGroupId` stay unchanged (standalone use).

- [ ] **Step 1: Update the failing test to the new contract** — expectations: `user.id === 'U00001'`; `transactionGets === ['document','document']` (lookup, then counter); `transactionWrites === ['counters/userNo','users/U00001','users/U00001/private/profile','userLookups/auth-1']`; `userLookups/auth-1` equals `{ userId: 'U00001' }`.
- [ ] **Step 2: Run** `npx vitest run src/lib/db.test.js` — FAIL (current code produces `U00001` only via a nested transaction; gets/writes lists don't match, and the current stale expectation was `Ugenerated-id`).
- [ ] **Step 3: Implement** the restructure per the Interfaces block. Keep all existing lookup/legacy-migration logic and comments.
- [ ] **Step 4: Run** `npx vitest run src/lib/db.test.js` — all pass, including the two Task 2 tests.
- [ ] **Step 5:** `npm test && npm run lint && npm run build`.
- [ ] **Step 6: Commit** `fix: reserve user id inside the profile transaction`

### Task 5: selfLeave rules + leave error feedback

**Files:**
- Modify: `firestore.rules:33-61` (add `selfLeave()` function, allow it in the groups update path)
- Modify: `src/app/tabs/Home.jsx:15-29` (wrap the leave write in try/catch)
- Test: `tests/rules/firestore.rules.test.js` (extend)

**Interfaces:**
- Produces: `selfLeave()` rule — `canWrite()`, `currentUserId() in resource.data.activeMemberIds`, activeMemberIds loses exactly `currentUserId` and gains nothing (`removedActive.hasOnly([currentUserId()]) && removedActive.size() == 1 && addedActive.size() == 0` using `toSet()`), formerMemberIds gains exactly `currentUserId` and loses nothing, adminIds gains nothing, members list size unchanged, last-admin guard (`!((currentUserId() in resource.data.adminIds) && resource.data.adminIds.size() == 1 && resource.data.activeMemberIds.size() > 1)`), and `diff().affectedKeys().hasOnly(['members','activeMemberIds','formerMemberIds','adminIds'])`. Add `|| selfLeave()` to the groups `allow update` line. Document the accepted trade-off in a rules comment: individual member-record contents cannot be index-validated in rules, so the client shape (`applyLeave`) is the source of record structure — same trust level as ledger fields.
- Home.jsx: `leave()` wraps `db.saveGroup(...)` in try/catch; on error `alert('Could not leave the house — please try again.')`.

- [ ] **Step 1: Write the failing rules tests** (follow the existing harness: `doSeed()`, `seedGroup(overrides)`, `testEnv.authenticatedContext('authb').firestore()`, `assertSucceeds`/`assertFails`, and a `describe.skipIf(!up || !rulesLoaded)` block):
  - member `b` (signed in, `activeMemberIds: ['a','b']`) removing self → succeeds.
  - member `b`'s write that removes `a` instead → fails.
  - admin `a` alone with two actives (last admin) removing self → fails; with a second admin present → succeeds.
  - member `b`'s leave write that also touches `receipts` → fails (affectedKeys guard).
- [ ] **Step 2: Run the rules suite** — start the emulator if possible: `npx firebase-tools emulators:exec --only firestore "npm run test:rules"` (or background `emulators:start` then `npm run test:rules`). If Java/emulator unavailable, note the skip and rely on Step 5 verification; report honestly.
  Expected: new tests FAIL against current rules (no selfLeave path → member leave denied).
- [ ] **Step 3: Implement** `selfLeave()` in `firestore.rules` and the Home.jsx try/catch.
- [ ] **Step 4: Re-run the rules suite** — pass.
- [ ] **Step 5:** `npm test && npm run lint && npm run build`.
- [ ] **Step 6: Commit** `fix: allow members to leave a house via selfLeave rules`

### Task 6: Counters rule hardening

**Files:**
- Modify: `firestore.rules:104-108`
- Test: `tests/rules/firestore.rules.test.js` (extend)

**Interfaces:**
- Produces: counters `read: if isSignedIn()`; `create: if isSignedIn() && keys().hasOnly(['value']) && value is int && value == 1`; `update: if isSignedIn() && keys().hasOnly(['value']) && value is int && value == resource.data.value + 1`; `delete: if false`.

- [ ] **Step 1: Write the failing rules tests**: increment +1 by a signed-in user succeeds (and create with value 1 on a missing counter succeeds); setting an arbitrary value fails; writing the same/old value fails; delete fails; adding extra fields fails.
- [ ] **Step 2: Run the rules suite** — expect the increment/create tests to already pass, the denial tests to FAIL (current rule allows everything).
- [ ] **Step 3: Implement** the rule change.
- [ ] **Step 4: Re-run the rules suite** — pass, and Task 5's tests still pass.
- [ ] **Step 5:** `npm test && npm run lint && npm run build`.
- [ ] **Step 6: Commit** `fix: counters accept only monotonic +1 increments`

### Task 7: OCR route authentication (jose)

**Files:**
- Create: `src/lib/token-verify.js`
- Modify: `src/app/api/ocr/route.js`, `src/app/tabs/ReceiptTab.jsx` (`scan`), `package.json` (add `jose` dependency)
- Test: `src/lib/token-verify.test.js`, `src/app/api/ocr/route.test.js` (create both)

**Interfaces:**
- Produces: `async function verifyFirebaseIdToken(token, { projectId = 'selfduit', jwks } = {})` — uses `createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))` unless `jwks` is injected (test seam); `jwtVerify(token, keyStore, { issuer: 'https://securetoken.google.com/' + projectId, audience: projectId, algorithms: ['RS256'] })`; returns the payload; throws on invalid/expired/wrong-audience.
- Route: after the `OCR_SERVICE_URL` 503 check, read the `Authorization: Bearer <token>` header; missing or failing `verifyFirebaseIdToken` → `NextResponse.json({ error: 'Please sign in to scan receipts.' }, { status: 401 })`.
- ReceiptTab `scan()`: `const token = await auth.currentUser?.getIdToken()` (import `auth` from `../../lib/firebase.js`); if no token set the failed state; pass `headers: { Authorization: 'Bearer ' + token }` to `fetch('/api/ocr', ...)`.
- Read `node_modules/next/dist/docs/` for the current Route Handler API before editing the route (repo rule).

- [ ] **Step 1: Write failing tests**:
  - `token-verify.test.js`: with `jose`'s `generateKeyPair('RS256')`, export the public JWK, sign a token via `new SignJWT({ sub: 'uid-1' }).setProtectedHeader({alg:'RS256'}).setIssuedAt().setExpirationTime('1h').setIssuer('https://securetoken.google.com/selfduit').setAudience('selfduit').sign(privateKey)` → `verifyFirebaseIdToken(token, { jwks: { keys: [publicJwk] } })` resolves with payload containing `sub`. An expired token (`.setExpirationTime('-1h')`) rejects. A token with audience `other-project` rejects.
  - `route.test.js` (`// @vitest-environment node` at top; `vi.mock` both `../../../lib/token-verify.js` and `../../../lib/ocr-parse.js`): request without Authorization header → 401; with a token where the mocked `verifyFirebaseIdToken` rejects → 401. (Do not test the sidecar forwarding path — leave that to existing behavior.)
- [ ] **Step 2: Run** `npx vitest run src/lib/token-verify.test.js src/app/api/ocr/route.test.js` — FAIL (module not found).
- [ ] **Step 3:** `npm install jose` (adds to `dependencies`).
- [ ] **Step 4: Implement** `token-verify.js`, the route guard, and the ReceiptTab token attach.
- [ ] **Step 5: Run** the two test files — pass.
- [ ] **Step 6:** `npm test && npm run lint && npm run build`.
- [ ] **Step 7: Commit** `fix: require a verified Firebase id token for /api/ocr`

### Task 8: Fresh profile state

**Files:**
- Modify: `src/lib/db.js` (add `getProfile`), `src/app/page.jsx:29-31` (refresh re-fetches profile)
- Test: `src/lib/db.test.js` (extend)

**Interfaces:**
- Produces: `async function getProfile(userId)` — `Promise.all([getDoc(users/{userId}), getDoc(users/{userId}/private/profile)])` → `mergeUser(publicData, privateData)` (defaults when docs are missing).
- `page.jsx`: `refresh` becomes: `setVersion(v => v + 1); if (me?.id) db.getProfile(me.id).then(setMe).catch(() => {});` — the guard keeps the auth-callback path (where `me` is not yet set) safe.

- [ ] **Step 1: Write the failing test** in `db.test.js`: seed `firestoreState.docs` with a public user doc `{ id: 'u1', name: 'Aina' }` at `users/u1` and `{ income: 50000, personalSpends: [{ id: 'p1', name: 'Coffee', sen: 1500, date: '2026-12-07' }] }` at `users/u1/private/profile`; `await getProfile('u1')` → merged object with both. Empty-seed case → `income` defaults to 80000, `personalSpends` `[]`.
- [ ] **Step 2: Run** `npx vitest run src/lib/db.test.js` — FAIL (`getProfile is not a function`).
- [ ] **Step 3: Implement** `getProfile` in `db.js` and the `refresh` change in `page.jsx`.
- [ ] **Step 4: Run** `npx vitest run src/lib/db.test.js` — pass.
- [ ] **Step 5:** `npm test && npm run lint && npm run build`.
- [ ] **Step 6: Commit** `fix: refresh the user profile after profile writes`

### Task 9: Whole-branch verification, review, ship (coordinator)

- [ ] `npm test`, `npm run lint`, `npm run build` fresh runs; quote output.
- [ ] Attempt the rules suite with the emulator; if available also `npm run test:rules`.
- [ ] Fresh reviewer subagent over the whole diff (superpowers:receiving/requesting-code-review flow); fix anything it finds.
- [ ] Push `fix/critical-accounting-and-security`, open PR to `main` (body summarising the seven fixes + evidence), squash-merge, delete branch.
- [ ] Deploy rules: `npx firebase-tools deploy --only firestore:rules --project selfduit` (user-approved); verify output.
- [ ] Update the branch note: rules deploy is a production change.
