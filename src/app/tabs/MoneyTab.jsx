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
import CountUp from '../../components/CountUp.jsx';
import EmptyState from '../../components/EmptyState.jsx';

// Category colours from the design tokens; fall back to the lavender accent
// for categories without a fixed colour (e.g. receipts' "others").
const CAT_COLOR = {
  rent: 'var(--c-rent)', electricity: 'var(--c-elec)', water: 'var(--c-water)',
  wifi: 'var(--c-wifi)', fuel: 'var(--c-fuel)', food: 'var(--c-food)',
  others: 'var(--accent2)',
};
const CAT_LABEL = {
  rent: 'Rent', electricity: 'Electricity', water: 'Water',
  wifi: 'Wi-Fi', fuel: 'Fuel', others: 'Others', variable: 'Personal',
};
const EXTRA_COLORS = ['#7ab8f5', '#e7a6d6', '#f0b48a', '#b9d98a', '#a99cf5', '#5fd6bd'];
const catColor = (c, i = 0) => CAT_COLOR[c] || EXTRA_COLORS[i % EXTRA_COLORS.length];
const catLabel = (c) => CAT_LABEL[c] || (c.charAt(0).toUpperCase() + c.slice(1));

const AXIS_TICK = { fontSize: 11, fill: 'var(--muted)' };

function ChartTip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="chart-tip">
      <div className="strong sm">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="sm">{p.name}: {RM(p.value)}</div>
      ))}
    </div>
  );
}

export default function MoneyTab({ me, group, groups, refresh, go }) {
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
  // as the Settle tab; only the current transfer's from/to/amountSen is sent
  // and a confirmed payment folds into balances on refresh.
  const markPaid = async (t) => {
    setBusy(true);
    await db.markTransferPaid(group.id, { from: t.from, to: t.to, amountSen: t.amountSen });
    setBusy(false);
    refresh();
  };

  const confirm = async (t) => {
    setBusy(true);
    await db.confirmTransfer(group.id, { from: t.from, to: t.to, amountSen: t.amountSen });
    setBusy(false);
    refresh();
  };

  const bars = [
    { label: 'Income', sen: sum.income, k: 'var(--c-rent)' },
    { label: 'My shares', sen: sum.myShares, k: 'var(--c-elec)' },
    { label: 'Spending', sen: sum.mySpends, k: 'var(--c-food)' },
    { label: 'Reserve', sen: sum.reserve, k: 'var(--c-water)' },
  ];
  const maxBar = Math.max(...bars.map((b) => b.sen), 1);
  const spends = me.personalSpends || [];
  const hasEntries = houseEntries(group).length > 0;

  return (
    <div>
      <h2>My Money</h2>

      <div className="btns" style={{ margin: '12px 0 18px' }}>
        <button className={'chip' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>All groups</button>
        {groups.map((g) => (
          <button key={g.id} className={'chip' + (filter === g.id ? ' on' : '')} onClick={() => setFilter(g.id)}>{g.name}</button>
        ))}
      </div>

      <div className="tiles t4">
        <div className="tile"><span className="muted sm">Total spent (my share)</span>
          <b><span className="cur">RM</span><CountUp value={totals.spent / 100} /></b></div>
        <div className="tile"><span className="muted sm">Paid out of pocket</span>
          <b><span className="cur">RM</span><CountUp value={totals.paid / 100} /></b></div>
        <div className="tile"><span className="muted sm">I owe</span>
          <b className="neg"><span className="cur">RM</span><CountUp value={totals.iOwe / 100} /></b></div>
        <div className="tile"><span className="muted sm">Owed to me</span>
          <b className="pos"><span className="cur">RM</span><CountUp value={totals.owedToMe / 100} /></b></div>
      </div>

      <div className="grid">
        <div className="card s4">
          <label style={{ marginTop: 0 }}>Monthly allowance / part-time income (RM)</label>
          <input type="number" step="0.01" defaultValue={(me.income / 100).toFixed(2)}
            onBlur={(e) => setIncome(e.target.value)} key={me.income} />
          <h3>Quick personal spend</h3>
          <div className="row free">
            <input placeholder="What for?" value={quickName} onChange={(e) => setQuickName(e.target.value)} style={{ flex: 1 }} />
            <input className="num" type="number" step="0.01" placeholder="RM" value={quickAmt} onChange={(e) => setQuickAmt(e.target.value)} style={{ width: 100 }} />
          </div>
          <button className="btn p full" style={{ marginTop: 12 }} onClick={addQuick} disabled={busy}>Add spend</button>
          {spends.map((p) => (
            <div key={p.id} className="row free muted sm"><span>{p.name} ({p.date})</span><span>{RM(p.sen)}</span></div>
          ))}
        </div>

        <div className="card s8">
          <strong>Usage vs previous bill</strong>
          {!kwh && <p className="muted sm">Electricity: need 2 posted bills to compare.</p>}
          {kwh && (
            <div className="row"><span>Electricity: {kwh.c} kWh vs {kwh.p} kWh</span>
              <strong className={kwh.alert ? 'neg' : 'pos'}>{kwh.risePct >= 0 ? '+' : ''}{kwh.risePct}%</strong></div>
          )}
          {!water && <p className="muted sm">Water: need 2 posted bills to compare.</p>}
          {water && (
            <div className="row"><span>Water: {water.c} m³ vs {water.p} m³</span>
              <strong className={water.alert ? 'neg' : 'pos'}>{water.risePct >= 0 ? '+' : ''}{water.risePct}%</strong></div>
          )}
          {kwh && kwh.alert && (
            <div className="err">Electricity usage rose {kwh.risePct}% — estimated extra cost ≈ {RM(Math.round((kwh.c - kwh.p) * 5700 / 3 / 100))} per person.</div>
          )}
          {water && water.alert && (
            <div className="err">Water usage rose {water.risePct}% — estimated extra cost ≈ {RM(Math.round((water.c - water.p) * 200 / 3))} per person.</div>
          )}
        </div>

        <div className="card full">
          <div className="seg">
            <button className={chart === 'time' ? 'on' : ''} onClick={() => { setChart('time'); setDrill(null); }}>Over time</button>
            <button className={chart === 'category' ? 'on' : ''} onClick={() => { setChart('category'); setDrill(null); }}>By category</button>
            <button className={chart === 'owes' ? 'on' : ''} onClick={() => { setChart('owes'); setDrill(null); }}>Who owes whom</button>
          </div>

          <div className="row free" style={{ gap: 10, marginTop: 4 }}>
            <label style={{ margin: 0 }}>From</label>
            <input type="date" className="narrow" value={dateFilter.from} onChange={(e) => setDateFilter((f) => ({ ...f, from: e.target.value }))} />
            <label style={{ margin: 0 }}>To</label>
            <input type="date" className="narrow" value={dateFilter.to} onChange={(e) => setDateFilter((f) => ({ ...f, to: e.target.value }))} />
            {categories.length > 1 && (
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={{ maxWidth: 160 }} aria-label="Category filter">
                <option value="">All</option>
                {categories.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
              </select>
            )}
          </div>

          {busy && <p className="muted sm">Updating…</p>}

          {!hasEntries && (
            <EmptyState art="chart" title="No spending yet"
              action={<button className="btn sm p" onClick={() => go('receipt')}>Split a receipt</button>}>
              Your spending chart appears once you post a receipt or bill.
            </EmptyState>
          )}

          {chart === 'time' && hasEntries && (
            <>
              <div className="seg" style={{ maxWidth: 360, marginTop: 14 }}>
                {['week', 'month', 'year'].map((m) => (
                  <button key={m} className={mode === m ? 'on' : ''} onClick={() => { setMode(m); setDrill(null); }}>
                    {m === 'week' ? 'Week' : m === 'month' ? '30 days' : 'Year'}
                  </button>
                ))}
              </div>
              <div className="chartbox">
                <ResponsiveContainer width="100%" height={220}>
                  {mode === 'year' ? (
                    <BarChart data={timeData} onClick={(s) => s && s.activePayload && s.activePayload[0] && setDrill({ dateKey: s.activePayload[0].payload.key })}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,.05)" />
                      <XAxis dataKey="label" tick={AXIS_TICK} />
                      <YAxis tickFormatter={(v) => 'RM' + v} tick={AXIS_TICK} width={70} />
                      <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(95,214,189,.06)' }} />
                      <Bar dataKey="sen" name="My spending" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  ) : (
                    <LineChart data={timeData} onClick={(s) => s && s.activePayload && s.activePayload[0] && setDrill({ dateKey: s.activePayload[0].payload.key })}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,.05)" />
                      <XAxis dataKey="label" tick={AXIS_TICK} interval={mode === 'week' ? 0 : 3} />
                      <YAxis tickFormatter={(v) => 'RM' + v} tick={AXIS_TICK} width={70} />
                      <Tooltip content={<ChartTip />} />
                      <Line type="monotone" dataKey="sen" name="My spending" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2, fill: 'var(--accent)' }} activeDot={{ r: 4, fill: 'var(--accent)' }} />
                    </LineChart>
                  )}
                </ResponsiveContainer>
              </div>
              <p className="muted sm">Tap a point to see the bills behind it.</p>
            </>
          )}

          {chart === 'category' && hasEntries && (
            <>
              <div className="chartbox">
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={catData} dataKey="sen" nameKey="category" cx="50%" cy="50%" innerRadius={50} outerRadius={80}
                      paddingAngle={2} stroke="none" onClick={(s) => s && s.category && setDrill({ category: s.category })}>
                      {catData.map((c, i) => <Cell key={c.category} fill={catColor(c.category, i)} />)}
                    </Pie>
                    <Tooltip content={<ChartTip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="legend">
                {catData.map((c, i) => (
                  <button key={c.category} className="catrow" style={{ border: 0, padding: '4px 0', flex: '0 1 auto' }}
                    onClick={() => setDrill({ category: c.category })}>
                    <span className="cat"><i className="dot" style={{ '--k': catColor(c.category, i) }}></i>{catLabel(c.category)} · {RM(c.sen)}</span>
                  </button>
                ))}
              </div>
              <p className="muted sm">Tap a slice to see the bills behind it.</p>
            </>
          )}

          {chart === 'owes' && (
            <>
              {owesData.length === 0 && <p className="muted sm">Everyone is settled.</p>}
              {owesData.length > 0 && (
                <div className="chartbox">
                  <ResponsiveContainer width="100%" height={Math.max(160, owesData.length * 56)}>
                    <BarChart data={owesData} layout="vertical" margin={{ left: 10, right: 20 }}>
                      <XAxis type="number" tickFormatter={(v) => 'RM' + v} tick={AXIS_TICK} />
                      <YAxis type="category" dataKey="label" tick={AXIS_TICK} width={140} />
                      <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(95,214,189,.06)' }} />
                      <Bar dataKey="sen" name="Owes" fill="var(--accent)" radius={[0, 6, 6, 0]} maxBarSize={20} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          )}
        </div>

        {drill && (
          <div className="card hl full">
            <div className="row free">
              <strong>{drill.category ? 'Category: ' + catLabel(drill.category) : 'Bills on ' + drill.dateKey}</strong>
              <button className="btn sm" onClick={() => setDrill(null)}>Close</button>
            </div>
            {drillEntries.length === 0 && <p className="muted sm">Nothing behind this section (or filtered out).</p>}
            {drillEntries.map((e) => (
              <div key={e.id} className="row free muted sm">
                <span>{e.kind === 'receipt' ? e.source.merchant : catLabel(e.source.type)} · {e.date}</span>
                <span>{RM(e.shares[me.id] || 0)} (my share)</span>
              </div>
            ))}
          </div>
        )}

        <div className="s7">
          <h3>Debts — mark as paid (receiver confirms)</h3>
          {transfers.length === 0 && <p className="muted sm">No outstanding debts in {group.name}.</p>}
          {transfers.map((t) => {
            const mine = t.from === me.id || t.to === me.id;
            return (
              <div key={t.from + '>' + t.to} className="card">
                <div className="row free">
                  <strong>{userName(t.from)} → {userName(t.to)}</strong>
                  <strong>{RM(t.amountSen)}</strong>
                </div>
                <div className="btns" style={{ marginTop: 12 }}>
                  <button className={'btn sm' + (t.paidByDebtor ? ' marked' : '')} style={{ flex: 1 }}
                    onClick={() => markPaid(t)}
                    disabled={t.paidByDebtor || !mine}>
                    {t.from === me.id ? 'Mark paid' : 'Debtor taps "Mark paid"'}
                  </button>
                  <button className={'btn sm p' + (t.confirmedByCreditor ? ' marked' : '')} style={{ flex: 1 }}
                    onClick={() => confirm(t)}
                    disabled={!t.paidByDebtor || t.confirmedByCreditor || !mine}>
                    {t.to === me.id ? 'Confirm' : 'Creditor taps "Confirm"'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="s5">
          <h3>Totals (all groups)</h3>
          <div className="card">
            <div className="row"><span>Income</span><strong>{RM(sum.income)}</strong></div>
            <div className="row"><span>My shares ({filter === 'all' ? 'all groups' : (groups.find((g) => g.id === filter) || {}).name || ''})</span><span>{RM(sum.myShares)}</span></div>
            <div className="row"><span>Variable living costs</span><span>{RM(sum.mySpends)}</span></div>
            <div className="row"><span>Unrepaid (I paid for others)</span><span>{RM(sum.unrepaid)}</span></div>
            <div className="row"><span>Utility reserve</span><span>{RM(sum.reserve)}</span></div>
            <div className="row"><strong>Daily spending rate</strong><strong>{RM(Math.round(sum.mySpends / Math.max(1, sum.daysLeft)))} / day</strong></div>
          </div>
        </div>

        <div className="card s8">
          <strong>Comparison</strong>
          {bars.map((b) => (
            <div key={b.label} className="catrow">
              <span className="cat"><i className="dot" style={{ '--k': b.k }}></i>{b.label}</span>
              <div className="bar" style={{ flex: 1 }}><i className="k" style={{ width: `${(b.sen / maxBar) * 100}%`, '--k': b.k }}></i></div>
              <span>{RM(b.sen)}</span>
            </div>
          ))}
        </div>

        <div className="card s4">
          <strong>Safe to spend</strong>
          <div className="hero-txt">
            <span className="muted sm">across all my groups, per day</span>
            <b className="sm" style={{ fontSize: 30, fontWeight: 800, letterSpacing: -1, color: 'var(--accent)', margin: '6px 0' }}>
              <span className="cur">RM</span><CountUp value={sum.safePerDay / 100} />
            </b>
          </div>
          <p className="muted sm">(income − shares − spending − unrepaid − reserve) ÷ {sum.daysLeft} days left</p>
        </div>
      </div>
    </div>
  );
}
