'use client';

import React, { useRef, useState } from 'react';
import { RM, toSen, todayISO, daysUntil } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { auth } from '../../lib/firebase.js';
import { computeBillShares, activeMembers, defaultSharers } from '../../lib/store.js';

const BILL_TYPES = [
  ['electricity', '⚡ Electricity'],
  ['water', '💧 Water'],
  ['wifi', '📶 Wi-Fi'],
  ['rent', '🏠 Rent'],
  ['fuel', '⛽ Car fuel'],
];

function newBill(group, me, type) {
  const today = todayISO();
  const active = activeMembers(group);
  const base = {
    id: db.uid('b'),
    type,
    paidBy: me.id,
    posted: false,
    date: today,
    totalSen: type === 'rent' ? 90000 : 12000,
    mode: 'equal',
    sharers: [...active],
    periodFrom: today,
    periodTo: today,
  };
  if (type === 'electricity') {
    return { ...base, dueDate: today, unitsKwh: 210, acMembers: [me.id], acWeight: 6, nonAcWeight: 4 };
  }
  if (type === 'water') {
    return { ...base, dueDate: today, unitsM3: 12 };
  }
  if (type === 'fuel') {
    return { ...base, km: 100, efficiency: 12, fuelPriceSen: 205 };
  }
  return { ...base, dueDate: today, repeatsMonthly: true };
}

// Per bill type: the Receipt page's featured card layout — headline row
// (type + total), "Paid by …" + date row, one share row per member — repeated
// for every posted bill of this type, with payment status and the type's
// receipt insertion point (photo → OCR → draft). Reads the same group.bills
// fields (totalSen, paidBy, date, shares) — no separate stored data.
function BillTypeBlock({ label, type, group, userName, onInsertReceipt }) {
  const posted = group.bills.filter((b) => b.type === type && b.posted);
  const pending = group.bills.filter((b) => b.type === type && !b.posted);
  return (
    <div className="card">
      <div className="row"><strong>{label}</strong><span>{posted.length} posted</span></div>
      <div className="row muted small">
        <span>{pending.length} pending</span>
        <span className={posted.length ? 'pos' : ''}>{posted.length ? '✅ Paid' : '⏳ Not paid yet'}</span>
      </div>
      {posted.length === 0 && <p className="muted small">None yet.</p>}
      {posted.map((b) => (
        <div key={b.id} className="card">
          <div className="row"><strong>{label}</strong><span>{RM(b.totalSen)}</span></div>
          <div className="row muted small"><span>Paid by {userName(b.paidBy)}</span><span>{b.date}</span></div>
          {Object.keys(b.shares || {}).map((m) => (
            <div key={m} className="row small"><span>{userName(m)}</span><span>{RM(b.shares[m] || 0)}</span></div>
          ))}
        </div>
      ))}
      <div className="row btnrow">
        <button className="btn small" onClick={() => onInsertReceipt(type)}>📷 Insert receipt</button>
      </div>
    </div>
  );
}

export default function BillsTab({ me, group, refresh }) {
  const [draft, setDraft] = useState(null);
  const [scan, setScan] = useState({ state: 'idle', reason: '' }); // idle | scanning | failed
  const fileInput = useRef(null);
  const scanType = useRef(null);

  const memberIds = activeMembers(group);
  const daysHome = group.daysHome || {};
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  // Real OCR: upload a utility bill photo, prefill the draft from the scan.
  const scanBill = async (type, file) => {
    if (!file) return;
    setScan({ state: 'scanning', reason: '' });
    try {
      // The OCR route is auth-gated: signed-in users only.
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setScan({ state: 'failed', reason: 'Please sign in to scan bills.' });
        return;
      }
      const form = new FormData();
      form.append('file', file);
      form.append('type', 'utility');
      const res = await fetch('/api/ocr', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: form,
      });
      const json = await res.json();
      if (!res.ok) {
        setScan({ state: 'failed', reason: json.error || 'OCR failed.' });
        return;
      }
      const { parsed } = json;
      if (parsed.unreadable) {
        setScan({ state: 'failed', reason: parsed.reason || 'Could not read this bill.' });
        return;
      }
      setDraft((d) => {
        const base = d || newBill(group, me, type);
        return {
          ...base,
          totalSen: parsed.totalSen != null ? parsed.totalSen : base.totalSen,
          date: parsed.date || base.date,
          ocrConfidence: parsed.confidence ?? null,
        };
      });
      setScan({ state: 'idle', reason: '' });
    } catch {
      setScan({ state: 'failed', reason: 'Could not reach the app server. Is it running?' });
    }
  };

  const startScan = (type) => {
    scanType.current = type;
    setDraft(newBill(group, me, type));
    fileInput.current?.click();
  };

  const startNew = (type) => setDraft(newBill(group, me, type));

  if (!draft) {
    return (
      <div>
        <h2>Bills</h2>
        <div className="row btnrow wrap">
          {BILL_TYPES.map(([type, label]) => (
            <React.Fragment key={type}>
              <button className="btn big" onClick={() => startScan(type)}>{label}</button>
            </React.Fragment>
          ))}
        </div>

        {BILL_TYPES.map(([type, label]) => (
          <BillTypeBlock key={type} label={label} type={type} group={group}
            userName={userName} onInsertReceipt={startScan} />
        ))}
        <input ref={fileInput} type="file" accept="image/*" hidden
          onChange={(e) => { scanBill(scanType.current, e.target.files[0]); e.target.value = ''; }} />

        {scan.state === 'scanning' && <p className="muted small">Scanning bill… (real OCR, can take a minute)</p>}
        {scan.state === 'failed' && (
          <div className="card">
            <div className="error">{scan.reason}</div>
            <div className="row btnrow">
              <button className="btn small" onClick={() => fileInput.current?.click()}>🔁 Retry with another image</button>
              <button className="btn ghost small" onClick={() => { setDraft(newBill(group, me, scanType.current)); setScan({ state: 'idle', reason: '' }); }}>✍ Enter manually</button>
            </div>
          </div>
        )}

        <p className="muted small">Pick a category, then snap or upload the bill — OCR reads the amount due and prefills the draft. You can also type values in manually.</p>

        <h3>Posted bills</h3>
        {group.bills.filter((b) => b.posted).length === 0 && <p className="muted small">None yet.</p>}
        {group.bills.filter((b) => b.posted).map((b) => (
          <div key={b.id} className="card">
            <div className="row"><strong>{b.type}</strong><span>{RM(b.totalSen)}</span></div>
            <div className="row muted small"><span>Paid by {userName(b.paidBy)}</span><span>{b.date}</span></div>
            {Object.keys(b.shares || {}).map((m) => (
              <div key={m} className="row small"><span>{userName(m)}</span><span>{RM(b.shares[m] || 0)}</span></div>
            ))}
          </div>
        ))}

        <h3>Upcoming (unposted)</h3>
        {group.bills.filter((b) => !b.posted).length === 0 && <p className="muted small">Nothing pending.</p>}
        {group.bills.filter((b) => !b.posted).map((b) => (
          <div key={b.id} className="card">
            <div className="row"><strong>{b.type}</strong><span>{RM(b.totalSen)}</span></div>
            <div className="row muted small"><span>Due {b.dueDate}</span><span>{daysUntil(b.dueDate, todayISO())} days left</span></div>
          </div>
        ))}
      </div>
    );
  }

  const isFuel = draft.type === 'fuel';
  const isUtil = draft.type === 'electricity' || draft.type === 'water';

  const f = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  const total = isFuel
    ? Math.round((draft.km / draft.efficiency) * draft.fuelPriceSen)
    : draft.totalSen;

  const shares = computeBillShares({ ...draft, totalSen: total }, memberIds, daysHome);

  const setMode = (mode) => f('mode', mode);
  const toggleSharer = (m) =>
    setDraft((d) => {
      const cur = d.sharers || memberIds;
      const next = cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m];
      return { ...d, sharers: next.length ? next : cur };
    });
  const toggleAC = (m) =>
    setDraft((d) => ({
      ...d,
      acMembers: (d.acMembers || []).includes(m)
        ? d.acMembers.filter((x) => x !== m)
        : [...(d.acMembers || []), m],
    }));

  const post = async () => {
    const g = await db.getGroup(group.id);
    // Record a share for EVERY member of the household (0 for non-sharers) so
    // the distribution is saved and visible to all members, not just the payer.
    const fullShares = {};
    g.members.forEach((m) => (fullShares[m.userId] = shares[m.userId] || 0));
    const b = { ...draft, totalSen: total, posted: true, shares: fullShares };
    g.bills.push(b);
    if ((b.type === 'wifi' || b.type === 'rent') && b.repeatsMonthly) {
      const next = new Date();
      next.setMonth(next.getMonth() + 1);
      next.setDate(1);
      g.bills.push({
        ...b, id: db.uid('b'), posted: false,
        date: next.toISOString().slice(0, 10),
        dueDate: next.toISOString().slice(0, 10),
      });
    }
    await db.saveGroup(g);
    setDraft(null);
    refresh();
  };

  const draftSharers = draft.sharers || memberIds;
  const zeroDays = draft.mode !== 'equal' && memberIds.every((m) => (daysHome[m] || 0) === 0);
  const sharerDaysZero =
    draft.mode === 'days' && draftSharers.every((m) => (daysHome[m] || 0) === 0);

  return (
    <div>
      <h2>{draft.type} bill (draft)</h2>

      <div className="card">
        <label>Split among (tap to include/exclude)</label>
        <div className="row btnrow">
          {memberIds.map((m) => (
            <button key={m} className={'btn pick' + (draftSharers.includes(m) ? ' selected' : '')}
              onClick={() => toggleSharer(m)}>{userName(m)}</button>
          ))}
        </div>
        <p className="muted small">Members who were in the house for the billing period are pre-selected.</p>
      </div>

      <div className="card">
        <label>Paid by</label>
        <div className="row btnrow">
          {memberIds.map((m) => (
            <button key={m} className={'btn pick' + (draft.paidBy === m ? ' selected' : '')}
              onClick={() => f('paidBy', m)}>{userName(m)}</button>
          ))}
        </div>
      </div>

      {isUtil && (
        <div className="card">
          <div className="row"><label className="inline">Billing from</label>
            <input type="date" value={draft.periodFrom} onChange={(e) => f('periodFrom', e.target.value)} /></div>
          <div className="row"><label className="inline">Billing to</label>
            <input type="date" value={draft.periodTo} onChange={(e) => f('periodTo', e.target.value)} /></div>
          <div className="row"><label className="inline">Due date</label>
            <input type="date" value={draft.dueDate} onChange={(e) => f('dueDate', e.target.value)} /></div>
          <div className="row"><label className="inline">{draft.type === 'electricity' ? 'Units (kWh)' : 'Units (m³)'}</label>
            <input type="number" min="0" className="narrow" value={draft.type === 'electricity' ? draft.unitsKwh : draft.unitsM3}
              onChange={(e) => f(draft.type === 'electricity' ? 'unitsKwh' : 'unitsM3', parseFloat(e.target.value) || 0)} /></div>
          <div className="row"><label className="inline">Total RM</label>
            <input type="number" step="0.01" className="narrow" value={(draft.totalSen / 100).toFixed(2)}
              onChange={(e) => f('totalSen', toSen(e.target.value))} /></div>
        </div>
      )}

      {isFuel && (
        <div className="card">
          <div className="row"><label className="inline">Distance (km)</label>
            <input type="number" min="0" className="narrow" value={draft.km} onChange={(e) => f('km', parseFloat(e.target.value) || 0)} /></div>
          <div className="row"><label className="inline">Car efficiency (km/L)</label>
            <input type="number" min="1" step="0.1" className="narrow" value={draft.efficiency} onChange={(e) => f('efficiency', parseFloat(e.target.value) || 1)} /></div>
          <div className="row"><label className="inline">Fuel price (RM/L)</label>
            <input type="number" step="0.01" className="narrow" value={(draft.fuelPriceSen / 100).toFixed(2)}
              onChange={(e) => f('fuelPriceSen', toSen(e.target.value))} /></div>
          <div className="row"><strong>Fuel total</strong><strong>{RM(total)}</strong></div>
        </div>
      )}

      {!isFuel && !isUtil && (
        <div className="card">
          <div className="row"><label className="inline">Total RM</label>
            <input type="number" step="0.01" className="narrow" value={(draft.totalSen / 100).toFixed(2)}
              onChange={(e) => f('totalSen', toSen(e.target.value))} /></div>
          {(draft.type === 'wifi' || draft.type === 'rent') && (
            <div className="row"><label className="inline">Due date</label>
              <input type="date" value={draft.dueDate} onChange={(e) => f('dueDate', e.target.value)} /></div>
          )}
        </div>
      )}

      <h3>Split mode</h3>
      {isFuel ? (
        <p className="muted small">Fuel is split by days stayed (who actually used the shared car this period).</p>
      ) : (
        <div className="row btnrow wrap">
          <button className={'btn pick' + (draft.mode === 'equal' ? ' selected' : '')} onClick={() => setMode('equal')}>Equal</button>
          <button className={'btn pick' + (draft.mode === 'days' ? ' selected' : '')} onClick={() => setMode('days')}>Days stayed</button>
          {draft.type === 'electricity' && (
            <button className={'btn pick' + (draft.mode === 'ac' ? ' selected' : '')} onClick={() => setMode('ac')}>AC vs Non-AC</button>
          )}
        </div>
      )}

      {draft.mode === 'days' && (
        <div className="card">
          <p className="muted small">Enter each person's days at home this period.</p>
          {memberIds.map((m) => (
            <div key={m} className="row">
              <span>{userName(m)}</span>
              <input type="number" min="0" className="narrow"
                value={daysHome[m] || 0}
                onChange={async (e) => {
                  const v = Math.max(0, parseInt(e.target.value) || 0);
                  setDraft((d) => d); // keep draft in sync visually
                  const g = await db.getGroup(group.id);
                  g.daysHome = g.daysHome || {};
                  g.daysHome[m] = v;
                  await db.saveGroup(g);
                  f('__daysTick', Date.now());
                }} />
            </div>
          ))}
        </div>
      )}

      {draft.mode === 'ac' && (
        <div className="card">
          <p className="muted small">Tick who used the AC, then set weights (default 60 / 40). Weight × days at home.</p>
          <div className="row btnrow">
            {memberIds.map((m) => (
              <button key={m} className={'btn pick' + ((draft.acMembers || []).includes(m) ? ' selected' : '')}
                onClick={() => toggleAC(m)}>{userName(m)}</button>
            ))}
          </div>
          <div className="row"><label className="inline">AC weight</label>
            <input type="number" min="1" className="narrow" value={draft.acWeight * 10}
              onChange={(e) => f('acWeight', Math.max(1, parseInt(e.target.value) || 60) / 10)} /></div>
          <div className="row"><label className="inline">Non-AC weight</label>
            <input type="number" min="1" className="narrow" value={draft.nonAcWeight * 10}
              onChange={(e) => f('nonAcWeight', Math.max(1, parseInt(e.target.value) || 40) / 10)} /></div>
        </div>
      )}

      <h3>Preview shares</h3>
      <div className="card">
        {memberIds.map((m) => (
          <div key={m} className="row"><span>{userName(m)}</span><strong>{RM(shares[m])}</strong></div>
        ))}
        <div className="row"><strong>Total</strong><strong>{RM(total)}</strong></div>
      </div>

      {zeroDays && <div className="error">All days at home are 0 — cannot split by days. Enter days or use Equal.</div>}
      {sharerDaysZero && <div className="error">The selected members all have 0 days at home — add days or use Equal.</div>}

      <button className="btn big" onClick={post} disabled={zeroDays || sharerDaysZero}>Post bill</button>
      <button className="btn ghost big" onClick={() => setDraft(null)}>Discard</button>
    </div>
  );
}
