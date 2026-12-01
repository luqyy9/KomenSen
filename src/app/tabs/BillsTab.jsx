'use client';

import React, { useState } from 'react';
import { RM, toSen, todayISO, daysUntil } from '../../lib/money.js';
import { computeBillShares, MEMBERS } from '../../lib/store.js';

function newBill(type) {
  const today = todayISO();
  const base = {
    id: 'b' + Date.now(),
    type,
    paidBy: 'A',
    posted: false,
    date: today,
    totalSen: type === 'rent' ? 90000 : type === 'wifi' ? 12000 : 12000,
    mode: 'equal',
    sharers: [...MEMBERS],
  };
  if (type === 'electricity') {
    return { ...base, periodFrom: today, periodTo: today, dueDate: today, unitsKwh: 210,
      acMembers: ['A'], acWeight: 6, nonAcWeight: 4 }; // weights are x10 (60 -> 6)
  }
  if (type === 'water') {
    return { ...base, periodFrom: today, periodTo: today, dueDate: today, unitsM3: 12 };
  }
  if (type === 'fuel') {
    return { ...base, km: 100, efficiency: 12, fuelPriceSen: 205 };
  }
  return { ...base, dueDate: today, repeatsMonthly: true };
}

export default function BillsTab({ state, update }) {
  const [draft, setDraft] = useState(null);

  const startNew = (type) => setDraft(newBill(type));

  if (!draft) {
    return (
      <div>
        <h2>Bills</h2>
        <div className="row btnrow wrap">
          <button className="btn big" onClick={() => startNew('electricity')}>⚡ Electricity</button>
          <button className="btn big" onClick={() => startNew('water')}>💧 Water</button>
          <button className="btn big" onClick={() => startNew('wifi')}>📶 Wi-Fi</button>
          <button className="btn big" onClick={() => startNew('rent')}>🏠 Rent</button>
          {state.fuel.sharedCar && <button className="btn big" onClick={() => startNew('fuel')}>⛽ Car fuel</button>}
        </div>
        <p className="muted small">Uploading a bill photo/PDF is simulated with sample OCR values — edit anything.</p>

        <h3>Posted bills</h3>
        {state.bills.filter((b) => b.posted).map((b) => (
          <div key={b.id} className="card">
            <div className="row"><strong>{b.type}</strong><span>{RM(b.totalSen)}</span></div>
            <div className="row muted small"><span>Paid by {b.paidBy}</span><span>{b.date}</span></div>
            {MEMBERS.map((m) => (
              <div key={m} className="row small"><span>{m}</span><span>{RM(b.shares[m] || 0)}</span></div>
            ))}
          </div>
        ))}

        <h3>Upcoming (unposted)</h3>
        {state.bills.filter((b) => !b.posted).length === 0 && <p className="muted small">Nothing pending.</p>}
        {state.bills.filter((b) => !b.posted).map((b) => (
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

  // For fuel: derive total from km / efficiency / price
  const total = isFuel
    ? Math.round((draft.km / draft.efficiency) * draft.fuelPriceSen)
    : draft.totalSen;

  const shares = isFuel
    ? computeBillShares({ ...draft, type: 'fuel', mode: 'days', totalSen: total }, state)
    : computeBillShares({ ...draft, totalSen: total }, state);

  const setMode = (mode) => f('mode', mode);
  const toggleSharer = (m) =>
    setDraft((d) => {
      const cur = d.sharers || [...MEMBERS];
      const next = cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m];
      // never allow zero sharers
      return { ...d, sharers: next.length ? next : cur };
    });
  const toggleAC = (m) =>
    setDraft((d) => ({
      ...d,
      acMembers: (d.acMembers || []).includes(m)
        ? d.acMembers.filter((x) => x !== m)
        : [...(d.acMembers || []), m],
    }));

  const post = () => {
    update((s) => {
      const b = { ...draft, totalSen: total, posted: true, shares };
      s.bills.push(b);
      // Wi-Fi and rent repeat monthly: schedule next occurrence on day 1
      if ((b.type === 'wifi' || b.type === 'rent') && b.repeatsMonthly) {
        const next = new Date();
        next.setMonth(next.getMonth() + 1);
        next.setDate(1);
        s.bills.push({
          ...b, id: 'b' + Math.random().toString(36).slice(2, 8), posted: false,
          date: next.toISOString().slice(0, 10),
          dueDate: next.toISOString().slice(0, 10),
        });
      }
    });
    setDraft(null);
  };

  const zeroDays = draft.mode !== 'equal' && MEMBERS.every((m) => (state.daysHome[m] || 0) === 0);
  const sharerDaysZero =
    draft.mode === 'days' &&
    (draft.sharers || [...MEMBERS]).every((m) => (state.daysHome[m] || 0) === 0);

  return (
    <div>
      <h2>{draft.type} bill (draft)</h2>

      <div className="card">
        <label>Split among (tap to include/exclude)</label>
        <div className="row btnrow">
          {MEMBERS.map((m) => (
            <button key={m} className={'btn pick' + ((draft.sharers || [...MEMBERS]).includes(m) ? ' selected' : '')}
              onClick={() => toggleSharer(m)}>{m}</button>
          ))}
        </div>
        <p className="muted small">Only selected members share this bill.</p>
      </div>

      <div className="card">
        <label>Paid by</label>
        <div className="row btnrow">
          {MEMBERS.map((m) => (
            <button key={m} className={'btn pick' + (draft.paidBy === m ? ' selected' : '')}
              onClick={() => f('paidBy', m)}>{m}</button>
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

      {!isFuel && (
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
          {MEMBERS.map((m) => (
            <div key={m} className="row">
              <span>{m}</span>
              <input type="number" min="0" className="narrow" value={state.daysHome[m]}
                onChange={(e) => update((s) => { s.daysHome[m] = Math.max(0, parseInt(e.target.value) || 0); })} />
            </div>
          ))}
        </div>
      )}

      {draft.mode === 'ac' && (
        <div className="card">
          <p className="muted small">Tick who used the AC, then set weights (default 60 / 40). Weight × days at home.</p>
          <div className="row btnrow">
            {MEMBERS.map((m) => (
              <button key={m} className={'btn pick' + ((draft.acMembers || []).includes(m) ? ' selected' : '')}
                onClick={() => toggleAC(m)}>{m}</button>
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
        {MEMBERS.map((m) => (
          <div key={m} className="row"><span>{m}</span><strong>{RM(shares[m])}</strong></div>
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
