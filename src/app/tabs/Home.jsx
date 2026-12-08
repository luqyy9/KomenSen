'use client';

import React from 'react';
import { RM } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { myMoneySummary, activeMembers, todayISO } from '../../lib/store.js';
import { applyLeave } from '../../lib/membership.js';
import Icon from '../../components/Icon.jsx';
import CountUp from '../../components/CountUp.jsx';
import RingGauge from '../../components/RingGauge.jsx';

export default function Home({ me, group, groups, refresh, go, bal }) {
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');
  const active = activeMembers(group);
  const sum = myMoneySummary(me, groups, group); // safe-to-spend across ALL groups
  const myBal = bal[me.id] || 0;

  // % of the month's allowance still free = safeSen / income. 0 when there is
  // no income set yet; the ring/bar only animate on tab open.
  const freePct = sum.income > 0
    ? Math.max(0, Math.min(100, Math.round((sum.safeSen / sum.income) * 100)))
    : 0;

  const leave = async () => {
    if (myBal !== 0) {
      alert(myBal > 0
        ? 'The house still owes you RM' + (myBal / 100).toFixed(2) + '. Settle up before leaving.'
        : 'You still owe RM' + (-myBal / 100).toFixed(2) + '. Settle up before leaving.');
      return;
    }
    if (!confirm(`Leave "${group.name}"? Your past shares stay in old bills.`)) return;
    const res = await db.leaveGroup(me.id, group.id);
    if (res.error) return;
    const left = applyLeave(res.group, me.id, todayISO());
    if (left.error) { alert(left.error); return; }
    try {
      await db.saveGroup(left.group, res.group);
    } catch {
      alert('Could not leave the house — please try again.');
      return;
    }
    refresh();
  };

  const signed = (v) => (v === 0 ? 'RM 0.00' : (v > 0 ? '+' : '') + RM(Math.abs(v)).replace('RM', 'RM '));
  // bar fill animates from 0: set width on mount via inline style + CSS transition
  const [barW, setBarW] = React.useState('0%');
  React.useEffect(() => {
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setBarW(freePct + '%'); return; }
    setBarW('0%');
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setBarW(freePct + '%')));
    return () => cancelAnimationFrame(r);
  }, [freePct]);

  return (
    <div>
      <h2>Home</h2>
      <p className="muted">{group.name} · {active.length} active of {group.members.length} member(s)</p>

      <div className="grid">
        <div className="s6">
          <div className="card hero">
            <div className="hero-in">
              <div className="hero-txt">
                <span className="muted sm">Safe to spend per day</span>
                <b><span className="cur">RM</span><CountUp value={sum.safePerDay / 100} /></b>
                <div className="bar hero-bar"><i style={{ width: barW }}></i></div>
                <span className="muted sm cap-m">{freePct}% of this month's allowance is still free</span>
                <span className="muted sm cap-t">Based on {RM(sum.income)} income and {sum.daysLeft} day{sum.daysLeft === 1 ? '' : 's'} left</span>
              </div>
              <RingGauge pct={freePct} />
            </div>
          </div>
        </div>

        <div className="s6">
          <div className="card" style={{ height: '100%' }}>
            <strong>Balances</strong>
            {group.members.map((m) => (
              <div key={m.userId} className="row">
                <span>{userName(m.userId)}{m.moveOut && <span className="tag">moved out</span>}</span>
                <strong className={bal[m.userId] > 0 ? 'pos' : bal[m.userId] < 0 ? 'neg' : ''}>
                  {signed(bal[m.userId] || 0)}
                </strong>
              </div>
            ))}
            <p className="muted sm" style={{ marginTop: 10 }}>Plus means others owe you. Minus means you owe.</p>
          </div>
        </div>

        <div className="tile s3 h">
          <span className="muted sm">Income (month)</span>
          <b><span className="cur">RM</span><CountUp value={sum.income / 100} /></b>
        </div>
        <div className="tile s3 h">
          <span className="muted sm">Days left</span>
          <b><CountUp value={sum.daysLeft} decimals={0} /></b>
        </div>

        <button className="card act p s6" onClick={() => go('receipt')}>
          <Icon name="rec" /><strong>Split a receipt</strong>
          <span className="muted sm">Scan, assign items, post</span>
        </button>
        <button className="card act s4 h" onClick={() => go('bills')}>
          <Icon name="bill" /><strong>Add a bill</strong>
          <span className="muted sm">Rent, utilities, fuel</span>
        </button>
        <button className="card act s4 h" onClick={() => go('settle')}>
          <Icon name="set" /><strong>Settle up</strong>
          <span className="muted sm">Netted into one balance</span>
        </button>
        <button className="card act d s4" onClick={leave}>
          <Icon name="leave" /><strong>Leave this house</strong>
          <span className="muted sm">Settle balances first</span>
        </button>
      </div>
    </div>
  );
}
