'use client';

import React, { useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import { RM, toSen, todayISO } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import {
  myMoneySummary, usageCompare, myHouseTotals, houseEntries, bucketByTime,
  sumByCategory, houseTransfers,
} from '../../lib/store.js';

const CHART_COLORS = ['#00796b', '#26a69a', '#4db6ac', '#80cbc4', '#b2dfdb', '#004d40', '#e0f2f1', '#f06292'];
const PIE_COLORS = CHART_COLORS.slice(0, 6);

function ChartTip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="chart-tip">
      <div className="small strong">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="small">{p.name}: {RM(p.value)}</div>
      ))}
    </div>
  );
}

export default function MoneyTab({ me, group, groups, refresh }) {
  const [filter, setFilter] = useState('all'); // 'all' | groupId
  const [mode, setMode] = useState('month'); // 'week' | 'month' | 'year'
  const [chart, setChart] = useState('time'); // 'time' | 'category' | 'owes'
  const [drill, setDrill] = useState(null); // { category } | { dateKey } | null
  const [dateFilter, setDateFilter] = useState({ from: '', to: '' });
  const [categoryFilter, setCategoryFilter] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickAmt, setQuickAmt] = useState('');
  const [busy, setBusy] = useState(false);

  const scoped = filter === 'all' ? groups : groups.filter((g) => g.id === filter);
  const sum = myMoneySummary(me, scoped, group);
  const kwh = usageCompare(group, 'electricity');
  const water = usageCompare(group, 'water');

  // ---- analytics scoped to the active house (Feature 3) ----
  const totals = myHouseTotals(group, me.id);
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  let entries = houseEntries(group);
  if (dateFilter.from) entries = entries.filter((e) => e.date >= dateFilter.from);
  if (dateFilter.to) entries = entries.filter((e) => e.date <= dateFilter.to);
  if (categoryFilter) entries = entries.filter((e) => e.category === categoryFilter);

  const timeData = bucketByTime(entries, me.id, mode).map((b) => ({ ...b, rm: b.sen / 100 }));
  const catData = Object.entries(sumByCategory(entries, me.id))
    .map(([category, sen]) => ({ category, sen, rm: sen / 100 }))
    .filter((c) => c.sen > 0)
    .sort((a, b) => b.sen - a.sen);
  const transfers = houseTransfers(group);
  const owesData = transfers.map((t) => ({
    ...t, rm: t.amountSen / 100,
    label: `${userName(t.from)} → ${userName(t.to)}`,
  }));

  const categories = [...new Set(houseEntries(group).map((e) => e.category))].sort();

  const drillEntries = drill
    ? entries.filter((e) => (drill.category ? e.category === drill.category : e.date === drill.dateKey))
    : [];

  const addQuick = async () => {
    const sen = toSen(quickAmt);
    if (!sen) return;
    setBusy(true);
    await db.updateUser(me.id, {
      personalSpends: [
        ...(me.personalSpends || []),
        { id: db.uid('p_'), name: quickName || 'Cash spending', sen, date: todayISO(), category: 'variable' },
      ],
    });
    setQuickName(''); setQuickAmt('');
    setBusy(false);
    refresh();
  };

  const setIncome = async (v) => { await db.updateUser(me.id, { income: toSen(v) }); refresh(); };

  // Mark a transfer paid (debtor) / confirmed (creditor) — same two-step flow
  // as the Settle tab; both flags true settle the debt and update balances.
  const setFlag = async (t, field) => {
    setBusy(true);
    const g = await db.getGroup(group.id);
    let rec = g.settlements.find((s) => s.from === t.from && s.to === t.to);
    if (!rec) {
      rec = { id: db.uid('s_'), from: t.from, to: t.to, amountSen: t.amountSen, paidByDebtor: false, confirmedByCreditor: false };
      g.settlements.push(rec);
    }
    rec[field] = true;
    await db.saveGroup(g);
    setBusy(false);
    refresh();
  };

  const bars = [
    { label: 'Income', sen: sum.income },
    { label: 'My shares', sen: sum.myShares },
    { label: 'Spending', sen: sum.mySpends },
    { label: 'Reserve', sen: sum.reserve },
  ];
  const maxBar = Math.max(...bars.map((b) => b.sen), 1);
  const spends = me.personalSpends || [];
  const hasEntries = houseEntries(group).length > 0;

  return (
    <div>
      <h2>My Money</h2>

      <div className="card">
        <label className="inline">Show</label>
        <div className="row btnrow wrap">
          <button className={'btn pick' + (filter === 'all' ? ' selected' : '')} onClick={() => setFilter('all')}>All groups</button>
          {groups.map((g) => (
            <button key={g.id} className={'btn pick' + (filter === g.id ? ' selected' : '')} onClick={() => setFilter(g.id)}>{g.name}</button>
          ))}
        </div>
      </div>

      <h3>In {group.name} — my totals</h3>
      <div className="card">
        <div className="row"><span>Total spent (my share)</span><strong>{RM(totals.spent)}</strong></div>
        <div className="row"><span>Total paid out of pocket</span><span>{RM(totals.paid)}</span></div>
        <div className="row"><span className="neg">I owe</span><strong className="neg">{RM(totals.iOwe)}</strong></div>
        <div className="row"><span className="pos">Owed to me</span><strong className="pos">{RM(totals.owedToMe)}</strong></div>
      </div>

      <div className="card">
        <label className="inline">Monthly allowance / part-time income (RM)</label>
        <div className="row">
          <input type="number" step="0.01" className="narrow" defaultValue={(me.income / 100).toFixed(2)}
            onBlur={(e) => setIncome(e.target.value)} key={me.income} />
        </div>
      </div>

      <h3>Charts — {group.name}</h3>
      <div className="card">
        <div className="row btnrow">
          <button className={'btn pick' + (chart === 'time' ? ' selected' : '')} onClick={() => { setChart('time'); setDrill(null); }}>Over time</button>
          <button className={'btn pick' + (chart === 'category' ? ' selected' : '')} onClick={() => { setChart('category'); setDrill(null); }}>By category</button>
          <button className={'btn pick' + (chart === 'owes' ? ' selected' : '')} onClick={() => { setChart('owes'); setDrill(null); }}>Who owes whom</button>
        </div>

        <div className="row">
          <label className="inline">From</label>
          <input type="date" className="narrow" value={dateFilter.from} onChange={(e) => setDateFilter((f) => ({ ...f, from: e.target.value }))} />
          <label className="inline">To</label>
          <input type="date" className="narrow" value={dateFilter.to} onChange={(e) => setDateFilter((f) => ({ ...f, to: e.target.value }))} />
        </div>
        {categories.length > 1 && (
          <div className="row">
            <label className="inline">Category</label>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">All</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}

        {busy && <p className="muted small">Updating…</p>}
        {!hasEntries && <p className="muted small">No posted bills or receipts yet — post one to see your charts.</p>}

        {chart === 'time' && hasEntries && (
          <>
            <div className="row btnrow">
              {['week', 'month', 'year'].map((m) => (
                <button key={m} className={'btn pick' + (mode === m ? ' selected' : '')} onClick={() => { setMode(m); setDrill(null); }}>
                  {m === 'week' ? 'Week' : m === 'month' ? '30 days' : 'Year'}
                </button>
              ))}
            </div>
            <div className="chartbox">
              <ResponsiveContainer width="100%" height={220}>
                {mode === 'year' ? (
                  <BarChart data={timeData} onClick={(s) => s && s.activePayload && s.activePayload[0] && setDrill({ dateKey: s.activePayload[0].payload.key })}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={(v) => 'RM' + v} tick={{ fontSize: 11 }} width={70} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: 'var(--accent-light)' }} />
                    <Bar dataKey="sen" name="My spending" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                ) : (
                  <LineChart data={timeData} onClick={(s) => s && s.activePayload && s.activePayload[0] && setDrill({ dateKey: s.activePayload[0].payload.key })}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={mode === 'week' ? 0 : 3} />
                    <YAxis tickFormatter={(v) => 'RM' + v} tick={{ fontSize: 11 }} width={70} />
                    <Tooltip content={<ChartTip />} />
                    <Line type="monotone" dataKey="sen" name="My spending" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
            <p className="muted small">Tap a point to see the bills behind it.</p>
          </>
        )}

        {chart === 'category' && hasEntries && (
          <>
            <div className="chartbox">
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={catData} dataKey="sen" nameKey="category" cx="50%" cy="50%" innerRadius={50} outerRadius={80}
                    paddingAngle={2} onClick={(s) => s && s.category && setDrill({ category: s.category })}>
                    {catData.map((c, i) => <Cell key={c.category} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="row wrap">
              {catData.map((c, i) => (
                <button key={c.category} className={'btn pick small tag-btn' + (drill && drill.category === c.category ? ' selected' : '')}
                  onClick={() => setDrill({ category: c.category })}>
                  <span className="dot" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} /> {c.category} · {RM(c.sen)}
                </button>
              ))}
            </div>
            <p className="muted small">Tap a slice to see the bills behind it.</p>
          </>
        )}

        {chart === 'owes' && (
          <>
            {owesData.length === 0 && <p className="muted small">Everyone is settled. 🎉</p>}
            {owesData.length > 0 && (
              <div className="chartbox">
                <ResponsiveContainer width="100%" height={Math.max(160, owesData.length * 56)}>
                  <BarChart data={owesData} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <XAxis type="number" tickFormatter={(v) => 'RM' + v} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={140} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: 'var(--accent-light)' }} />
                    <Bar dataKey="sen" name="Owes" fill="var(--accent)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        )}
      </div>

      {drill && (
        <div className="card highlight">
          <div className="row">
            <strong>{drill.category ? 'Category: ' + drill.category : 'Bills on ' + drill.dateKey}</strong>
            <button className="btn ghost small" onClick={() => setDrill(null)}>✕ Close</button>
          </div>
          {drillEntries.length === 0 && <p className="muted small">Nothing behind this section (or filtered out).</p>}
          {drillEntries.map((e) => (
            <div key={e.id} className="row small">
              <span>{e.kind === 'receipt' ? e.source.merchant : e.source.type} · {e.date}</span>
              <span>{RM(e.shares[me.id] || 0)} <span className="muted">(my share)</span></span>
            </div>
          ))}
        </div>
      )}

      <h3>Debts — mark as paid (receiver confirms)</h3>
      {transfers.length === 0 && <p className="muted small">No outstanding debts in {group.name}. 🎉</p>}
      {transfers.map((t) => {
        const mine = t.from === me.id || t.to === me.id;
        return (
          <div key={t.from + '>' + t.to} className="card">
            <div className="row">
              <strong>{userName(t.from)} → {userName(t.to)}</strong>
              <strong>{RM(t.amountSen)}</strong>
            </div>
            <div className="row btnrow">
              <button className={'btn pick' + (t.paidByDebtor ? ' selected' : '')}
                onClick={() => setFlag(t, 'paidByDebtor')}
                disabled={t.paidByDebtor || !mine}>
                {t.from === me.id ? 'Mark paid' : 'Debtor taps "Mark paid"'}
              </button>
              <button className={'btn pick' + (t.confirmedByCreditor ? ' selected' : '')}
                onClick={() => setFlag(t, 'confirmedByCreditor')}
                disabled={!t.paidByDebtor || t.confirmedByCreditor || !mine}>
                {t.to === me.id ? 'Confirm' : 'Creditor taps "Confirm"'}
              </button>
            </div>
            {t.paidByDebtor && t.confirmedByCreditor && <p className="pos small">✅ Settled</p>}
          </div>
        );
      })}

      <h3>Totals (all groups)</h3>
      <div className="card">
        <div className="row"><span>Income</span><strong>{RM(sum.income)}</strong></div>
        <div className="row"><span>My shares ({filter === 'all' ? 'all groups' : (groups.find((g) => g.id === filter) || {}).name || ''})</span><span>{RM(sum.myShares)}</span></div>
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

      <h3>Safe to spend (across all my groups)</h3>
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
        <button className="btn big" onClick={addQuick} disabled={busy}>+ Add</button>
        {spends.map((p) => (
          <div key={p.id} className="row small"><span>{p.name} ({p.date})</span><span>{RM(p.sen)}</span></div>
        ))}
      </div>

      <h3>Usage vs previous bill ({group.name})</h3>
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
