'use client';

import React, { useState } from 'react';
import { RM, toSen, todayISO } from '../../lib/money.js';
import { myMoneySummary, usageCompare, MEMBERS } from '../../lib/store.js';

export default function MoneyTab({ state, update }) {
  const sum = myMoneySummary(state);
  const [quickName, setQuickName] = useState('');
  const [quickAmt, setQuickAmt] = useState('');
  const kwh = usageCompare(state, 'electricity');
  const water = usageCompare(state, 'water');

  const addQuick = () => {
    const sen = toSen(quickAmt);
    if (!sen) return;
    update((s) => {
      s.personalSpends.push({ id: 'p' + Math.random().toString(36).slice(2, 8), name: quickName || 'Cash spending', sen, date: todayISO(), category: 'variable' });
    });
    setQuickName(''); setQuickAmt('');
  };

  const setIncome = (v) => update((s) => { s.income = toSen(v); });

  const bars = [
    { label: 'Income', sen: sum.income },
    { label: 'My shares', sen: sum.myShares },
    { label: 'Spending', sen: sum.mySpends },
    { label: 'Reserve', sen: sum.reserve },
  ];
  const maxBar = Math.max(...bars.map((b) => b.sen), 1);

  return (
    <div>
      <h2>My Money</h2>

      <div className="card">
        <div className="row"><span>Monthly allowance / part-time income (RM)</span></div>
        <div className="row">
          <input type="number" step="0.01" className="narrow" value={(state.income / 100).toFixed(2)}
            onChange={(e) => setIncome(e.target.value)} />
        </div>
      </div>

      <h3>Totals</h3>
      <div className="card">
        <div className="row"><span>Income</span><strong>{RM(sum.income)}</strong></div>
        <div className="row"><span>Utilities &amp; fixed bills (my shares)</span><span>{RM(sum.myShares)}</span></div>
        <div className="row"><span>Variable living costs (my spending)</span><span>{RM(sum.mySpends)}</span></div>
        <div className="row"><span>Unrepaid (I paid for others)</span><span>{RM(sum.unrepaid)}</span></div>
        <div className="row"><span>Utility reserve</span><span>{RM(sum.reserve)}</span></div>
      </div>

      <h3>Comparison</h3>
      <div className="card">
        {bars.map((b) => (
          <div key={b.label} className="barchart">
            <span className="small">{b.label}</span>
            <div className="bar"><div className="fill" style={{ width: `${(b.sen / maxBar) * 100}%` }} /></div>
            <span className="small">{RM(b.sen)}</span>
          </div>
        ))}
        <div className="row"><span>Daily spending rate</span><strong>{RM(Math.round(sum.mySpends / Math.max(1, sum.daysLeft)))} / day</strong></div>
      </div>

      <h3>Safe to spend</h3>
      <div className="card highlight">
        <div className="row">
          <span>(income − shares − spending − unrepaid − reserve) ÷ {sum.daysLeft} days left</span>
        </div>
        <div className="row"><strong className="big">{RM(sum.safePerDay)} / day</strong></div>
      </div>

      <h3>Quick-add personal cash spending</h3>
      <div className="card">
        <div className="row">
          <input placeholder="What?" value={quickName} onChange={(e) => setQuickName(e.target.value)} className="grow" />
          <input type="number" step="0.01" placeholder="RM" value={quickAmt} onChange={(e) => setQuickAmt(e.target.value)} className="narrow" />
        </div>
        <button className="btn big" onClick={addQuick}>+ Add</button>
        {state.personalSpends.map((p) => (
          <div key={p.id} className="row small"><span>{p.name} ({p.date})</span><span>{RM(p.sen)}</span></div>
        ))}
      </div>

      <h3>Usage vs previous bill</h3>
      <div className="card">
        {!kwh && <p className="muted small">Electricity: need 2 posted bills to compare.</p>}
        {kwh && (
          <div className="row">
            <span>Electricity: {kwh.c} kWh vs {kwh.p} kWh</span>
            <strong className={kwh.alert ? 'neg' : ''}>{kwh.risePct >= 0 ? '+' : ''}{kwh.risePct}%</strong>
          </div>
        )}
        {!water && <p className="muted small">Water: need 2 posted bills to compare.</p>}
        {water && (
          <div className="row">
            <span>Water: {water.c} m³ vs {water.p} m³</span>
            <strong className={water.alert ? 'neg' : ''}>{water.risePct >= 0 ? '+' : ''}{water.risePct}%</strong>
          </div>
        )}
        {kwh && kwh.alert && (
          <div className="error">
            ⚠ Electricity usage rose {kwh.risePct}% — estimated extra cost ≈ {RM(Math.round((kwh.c - kwh.p) * 5700 / 3 / 100))} per person.
          </div>
        )}
        {water && water.alert && (
          <div className="error">
            ⚠ Water usage rose {water.risePct}% — estimated extra cost ≈ {RM(Math.round((water.c - water.p) * 200 / 3))} per person.
          </div>
        )}
      </div>
    </div>
  );
}
