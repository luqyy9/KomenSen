// One-off migration: re-key every users/* profile doc to the U0000X format
// and rewrite all userId references inside groups. Run: node scripts/migrate-user-ids.mjs
const KEY = process.env.FB_KEY || 'AIzaSyDoGhU9XZIBRYLr5RKLbEIVNxrjMS6J-F0';
const BASE = `https://firestore.googleapis.com/v1/projects/selfduit/databases/(default)/documents`;

async function get(path) {
  const res = await fetch(`${BASE}/${path}?key=${KEY}&pageSize=100`);
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}
async function createDoc(col, docId, fields) {
  const res = await fetch(`${BASE}/${col}?documentId=${docId}&key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`CREATE ${col}/${docId}: ${res.status} ${await res.text()}`);
  return res.json();
}
async function patchDoc(path, fields) {
  const res = await fetch(`${BASE}/${path}?key=${KEY}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`PATCH ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}
async function deleteDoc(path) {
  const res = await fetch(`${BASE}/${path}?key=${KEY}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`DELETE ${path}: ${res.status} ${await res.text()}`);
}

// Firestore REST value <-> plain JS
function fv(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fv) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, x] of Object.entries(v)) fields[k] = fv(x);
    return { mapValue: { fields } };
  }
  throw new Error('unsupported value ' + typeof v);
}
function pv(v) {
  if (v === null || v === undefined || 'nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return parseInt(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(pv);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, pv(x)]));
  if ('timestampValue' in v) return v.timestampValue;
  throw new Error('unsupported field ' + JSON.stringify(v).slice(0, 80));
}
function docToPlain(doc) {
  return Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, pv(v)]));
}
function plainToFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) fields[k] = fv(v);
  return fields;
}

const U_LABEL = (n) => 'U' + String(n).padStart(5, '0');
// Every place a userId can appear inside a group doc.
function remapGroup(group, map) {
  const g = structuredClone(group);
  g.members = (g.members || []).map((m) => ({ ...m, userId: map[m.userId] || m.userId }));
  if (map[g.createdBy]) g.createdBy = map[g.createdBy];
  (g.receipts || []).forEach((r) => {
    if (map[r.paidBy]) r.paidBy = map[r.paidBy];
    const s2 = {};
    for (const [k, v] of Object.entries(r.shares || {})) s2[map[k] || k] = v;
    r.shares = s2;
    (r.items || []).forEach((it) => {
      if (Array.isArray(it.claimedBy)) it.claimedBy = it.claimedBy.map((c) => map[c] || c);
    });
    if (r.customShares) {
      const c2 = {};
      for (const [k, v] of Object.entries(r.customShares)) c2[map[k] || k] = v;
      r.customShares = c2;
    }
  });
  (g.bills || []).forEach((b) => {
    if (map[b.paidBy]) b.paidBy = map[b.paidBy];
    const s2 = {};
    for (const [k, v] of Object.entries(b.shares || {})) s2[map[k] || k] = v;
    b.shares = s2;
    if (Array.isArray(b.sharers)) b.sharers = b.sharers.map((c) => map[c] || c);
    if (Array.isArray(b.acMembers)) b.acMembers = b.acMembers.map((c) => map[c] || c);
  });
  if (g.daysHome) {
    const d2 = {};
    for (const [k, v] of Object.entries(g.daysHome)) d2[map[k] || k] = v;
    g.daysHome = d2;
  }
  (g.settlements || []).forEach((s) => {
    if (map[s.from]) s.from = map[s.from];
    if (map[s.to]) s.to = map[s.to];
  });
  return g;
}

const run = async () => {
  const usersRes = await get('users');
  const userDocs = (usersRes.documents || []).map((d) => ({ id: d.name.split('/').pop(), data: docToPlain(d) }));

  // Groups that already follow the format keep their numbers.
  const formatted = userDocs.filter((u) => /^U\d{5}$/.test(u.id));
  const legacy = userDocs.filter((u) => !/^U\d{5}$/.test(u.id));

  let maxNo = 0;
  formatted.forEach((u) => { maxNo = Math.max(maxNo, u.data.userNo || parseInt(u.id.slice(1))); });
  const counterRes = await get('counters/userNo');
  if (counterRes.fields) maxNo = Math.max(maxNo, pv(counterRes.fields.value) || 0);

  // authUid -> new U label. Legacy docs are keyed by the Auth UID itself.
  const map = {};
  formatted.forEach((u) => { if (u.data.authUid) map[u.data.authUid] = u.id; });

  const created = [];
  for (const u of legacy) {
    const authUid = u.data.authUid || u.id;
    if (map[authUid]) { console.log(`skip ${u.id}: authUid already mapped to ${map[authUid]}`); continue; }
    maxNo += 1;
    const label = U_LABEL(maxNo);
    const newUser = { ...u.data, id: label, authUid, userNo: maxNo, userNoLabel: label };
    await createDoc('users', label, plainToFields(newUser));
    await deleteDoc(`users/${u.id}`);
    map[authUid] = label;
    created.push(`${u.id} -> ${label} (${newUser.email})`);
    console.log(`migrated ${u.id} -> ${label} (${newUser.email})`);
  }

  await patchDoc('counters/userNo', { value: fv(maxNo) });
  console.log(`counter set to ${maxNo}`);

  // Rewrite group references.
  const groupsRes = await get('groups');
  for (const d of groupsRes.documents || []) {
    const gid = d.name.split('/').pop();
    const group = docToPlain(d);
    const remapped = remapGroup(group, map);
    await patchDoc(`groups/${gid}`, plainToFields(remapped));
    console.log(`remapped group ${gid}`);
  }

  console.log('\nSummary:');
  created.forEach((c) => console.log('  ' + c));
  if (!created.length) console.log('  nothing to migrate');
};

run().catch((e) => { console.error(e); process.exit(1); });
