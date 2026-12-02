// One-off renumbering: make user IDs contiguous (U00001..Un) in registration
// order and rewrite every reference inside groups. Run: node scripts/renumber-users.mjs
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
const docToPlain = (doc) => Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, pv(v)]));
const plainToFields = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fv(v)]));

const U_LABEL = (n) => 'U' + String(n).padStart(5, '0');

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
  const users = (usersRes.documents || []).map((d) => ({ id: d.name.split('/').pop(), data: docToPlain(d), createTime: d.createTime }));

  // Registration order: stored userNo, falling back to doc createTime.
  users.sort((a, b) => (a.data.userNo || 0) - (b.data.userNo || 0) || (a.createTime < b.createTime ? -1 : 1));

  // Two-phase rename avoids collisions: every user first moves to a temp ID.
  const map = {}; // old id -> final id
  const tempCreates = [];
  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    const final = U_LABEL(i + 1);
    map[u.id] = final;
    if (u.id !== final) tempCreates.push({ from: u.id, to: final, user: u.data });
  }

  for (const t of tempCreates) {
    await createDoc('users', `tmp_${t.to}`, plainToFields({ ...t.user, id: t.to, userNo: parseInt(t.to.slice(1)), userNoLabel: t.to }));
    await deleteDoc(`users/${t.from}`);
    console.log(`phase1 ${t.from} -> tmp_${t.to}`);
  }
  for (const t of tempCreates) {
    await patchDoc(`users/tmp_${t.to}`, plainToFields({ ...t.user, id: t.to, userNo: parseInt(t.to.slice(1)), userNoLabel: t.to }));
    await createDoc('users', t.to, plainToFields({ ...t.user, id: t.to, userNo: parseInt(t.to.slice(1)), userNoLabel: t.to }));
    await deleteDoc(`users/tmp_${t.to}`);
    console.log(`phase2 tmp_${t.to} -> ${t.to}`);
  }

  await patchDoc('counters/userNo', { value: fv(users.length) });
  console.log(`counter set to ${users.length}`);

  const groupsRes = await get('groups');
  for (const d of groupsRes.documents || []) {
    const gid = d.name.split('/').pop();
    const group = docToPlain(d);
    await patchDoc(`groups/${gid}`, plainToFields(remapGroup(group, map)));
    console.log(`remapped group ${gid}`);
  }

  console.log('\nFinal mapping:');
  users.forEach((u, i) => console.log(`  ${u.id} -> ${U_LABEL(i + 1)} (${u.data.email})`));
};

run().catch((e) => { console.error(e); process.exit(1); });
