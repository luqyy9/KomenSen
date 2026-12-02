// One-off migration: re-key every groups/* doc to the G0000X format and
// update lastGroupId pointers on user profiles. Run: node scripts/migrate-group-ids.mjs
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

const G_LABEL = (n) => 'G' + String(n).padStart(5, '0');

const run = async () => {
  const groupsRes = await get('groups');
  const groupDocs = (groupsRes.documents || []).map((d) => ({ id: d.name.split('/').pop(), data: docToPlain(d) }));

  const formatted = groupDocs.filter((g) => /^G\d{5}$/.test(g.id));
  const legacy = groupDocs.filter((g) => !/^G\d{5}$/.test(g.id));

  let maxNo = 0;
  formatted.forEach((g) => { maxNo = Math.max(maxNo, g.data.groupNo || parseInt(g.id.slice(1))); });
  const counterRes = await get('counters/groupNo');
  if (counterRes.fields) maxNo = Math.max(maxNo, pv(counterRes.fields.value) || 0);

  const map = {}; // old id -> new id
  formatted.forEach((g) => { map[g.id] = g.id; });

  const created = [];
  // Create in list order so numbering is deterministic.
  for (const g of legacy) {
    maxNo += 1;
    const label = G_LABEL(maxNo);
    const newGroup = { ...g.data, id: label, groupNo: maxNo, groupNoLabel: label };
    await createDoc('groups', label, plainToFields(newGroup));
    await deleteDoc(`groups/${g.id}`);
    map[g.id] = label;
    created.push(`${g.id} -> ${label} (${newGroup.name})`);
    console.log(`migrated ${g.id} -> ${label} (${newGroup.name})`);
  }

  await patchDoc('counters/groupNo', { value: fv(maxNo) });
  console.log(`counter set to ${maxNo}`);

  // lastGroupId on every user profile must point at the new ID.
  const usersRes = await get('users');
  for (const d of usersRes.documents || []) {
    const uid = d.name.split('/').pop();
    const user = docToPlain(d);
    if (user.lastGroupId && map[user.lastGroupId] && map[user.lastGroupId] !== user.lastGroupId) {
      user.lastGroupId = map[user.lastGroupId];
      await patchDoc(`users/${uid}`, plainToFields(user));
      console.log(`updated lastGroupId on ${uid} -> ${user.lastGroupId}`);
    }
  }

  console.log('\nSummary:');
  created.forEach((c) => console.log('  ' + c));
  if (!created.length) console.log('  nothing to migrate');
};

run().catch((e) => { console.error(e); process.exit(1); });
