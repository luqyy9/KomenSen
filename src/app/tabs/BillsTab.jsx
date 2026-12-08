'use client';

import { useState } from 'react';
import { RM, toSen, todayISO, daysUntil } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { computeBillShares, activeMembers, receiptTotal } from '../../lib/store.js';
import Icon from '../../components/Icon.jsx';
import EmptyState from '../../components/EmptyState.jsx';

const BILL_TYPES = [
  ['electricity', 'Electricity', 'bolt', 'var(--c-elec)'],
  ['water', 'Water', 'drop', 'var(--c-water)'],
  ['wifi', 'Wi-Fi', 'wifi', 'var(--c-wifi)'],
  ['rent', 'Rent', 'home', 'var(--c-rent)'],
  ['fuel', 'Car fuel', 'fuel', 'var(--c-fuel)'],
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
// (type + total), "Paid by …" + date row, one share row per member — for every
// posted bill of this type plus the receipts inserted on the Receipt page for
// this type. Display-only: uploading/attaching pictures happens solely on the
// Receipt page; both read the same group data — no separate stored data.
// Receipts inserted on the Receipt page are typed 'restaurant' or 'utility'
// (its utility scan covers TNB / water / internet), so utility receipts sync
// into the utility bill-type blocks below.
const RECEIPT_TYPES = ['electricity', 'water', 'wifi'];

function BillTypeBlock({ label, type, group, userName, receiptLabel }) {
  const posted = group.bills.filter((b) => b.type === type && b.posted);
  const pending = group.bills.filter((b) => b.type === type && !b.posted);
  const receipts = (group.receipts || []).filter(
    (r) => r.posted && r.type === 'utility' && RECEIPT_TYPES.includes(type),
  );
  const k = (BILL_TYPES.find(([t]) => t === type) || [])[3] || 'var(--c-rent)';
  return (
    <div className="card">
      <div className="row free"><strong><i className="dot" style={{ '--k': k }}></i>{label}</strong><span className="muted sm">{posted.length} posted</span></div>
      <div className="row free muted sm">
        <span>{pending.length} pending</span>
        <span className={posted.length ? 'pos' : ''}>{posted.length ? 'Paid' : 'Not paid yet'}</span>
      </div>
      {posted.length === 0 && receipts.length === 0 && <p className="muted sm" style={{ marginTop: 6 }}>None yet.</p>}
      {posted.map((b) => (
        <div key={b.id} className="item">
          <div className="row free"><strong>{label}</strong><span>{RM(b.totalSen)}</span></div>
          <div className="row free muted sm"><span>Paid by {userName(b.paidBy)}</span><span>{b.date}</span></div>
          {Object.keys(b.shares || {}).map((m) => (
            <div key={m} className="row free muted sm"><span>{userName(m)}</span><span>{RM(b.shares[m] || 0)}</span></div>
          ))}
        </div>
      ))}
      {receipts.map((r) => (
        <div key={r.id} className="item">
          <div className="row free"><strong>{receiptLabel(r)}</strong><span>{RM(receiptTotal(r))}</span></div>
          <div className="row free muted sm"><span>Paid by {userName(r.paidBy)}</span><span>{r.date}</span></div>
          {Object.keys(r.shares || {}).map((m) => (
            <div key={m} className="row free muted sm"><span>{userName(m)}</span><span>{RM(r.shares[m] || 0)}</span></div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function BillsTab({ me, group, refresh }) {
  const [draft, setDraft] = useState(null);

  const memberIds = activeMembers(group);
  const daysHome = group.daysHome || {};
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  // Receipts inserted on the Receipt page appear here too (same group data),
  // with the merchant as the featured headline like the Receipt page shows.
  const receiptLabel = (r) => r.merchant || 'Receipt';

  const startNew = (type) => setDraft(newBill(group, me, type));

  if (!draft) {
    const postedBills = group.bills.filter((b) => b.posted);
    const upcoming = group.bills.filter((b) => !b.posted);
    return (
      <div>
        <h2>Bills</h2>
        <div className="btns" style={{ margin: '12px 0 18px' }}>
          {BILL_TYPES.map(([type, label, icon, k]) => (
            <button key={type} className={'chip k' + (draft && draft.type === type ? ' on' : '')}
              style={{ '--k': k }} onClick={() => startNew(type)}>
              <Icon name={icon} />{label}
            </button>
          ))}
        </div>

        <div className="grid">
          {BILL_TYPES.map(([type, label, , , _t2]) => (
            <BillTypeBlock key={type} label={label} type={type} group={group}
              userName={userName} receiptLabel={receiptLabel} />
          ))}

          <div className="card full">
            <strong>Posted bills</strong>
            {postedBills.length === 0 && (
              <EmptyState art="calendar" title="No bills posted">
                Add rent, Wi-Fi or utilities above and they will show up here.
              </EmptyState>
            )}
            {postedBills.map((b) => (
              <div key={b.id} className="item">
                <div className="row free">
                  <strong><i className="dot" style={{ '--k': `var(--c-${b.type})` }}></i>{b.type}</strong>
                  <span>{RM(b.totalSen)}</span>
                </div>
                <div className="row free muted sm"><span>Paid by {userName(b.paidBy)}</span><span>{b.date}</span></div>
              </div>
            ))}

            <h3 style={{ marginTop: 18 }}>Upcoming (unposted)</h3>
            {upcoming.length === 0 && <p className="muted sm">Nothing pending.</p>}
            {upcoming.map((b) => (
              <div key={b.id} className="item" style={{ padding: '8px 0' }}>
                <div className="row free">
                  <strong><i className="dot" style={{ '--k': `var(--c-${b.type})` }}></i>{b.type}</strong>
                  <span>{RM(b.totalSen)}</span>
                </div>
                <div className="row free muted sm">
                  <span>Due {b.dueDate}</span>
                  <span>{daysUntil(b.dueDate, todayISO())} days left</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="muted sm">To scan or attach a bill photo, use the Receipt page. Everything added there shows up here.</p>
      </div>
    );
  }

  const isFuel = draft.type === 'fuel';
  const isUtil = draft.type === 'electricity' || draft.type === 'water';
  const draftMeta = BILL_TYPES.find(([t]) => t === draft.type) || ['', draft.type, '', 'var(--c-rent)'];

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
      <h2>Bills</h2>
      <p className="muted">{draftMeta[1]} bill (draft)</p>

      <div className="grid">
        <div className="card s7">
          <strong><i className="dot" style={{ '--k': draftMeta[3] }}></i>{draftMeta[1]} bill (draft)</strong>
          <label>Split among (tap to include/exclude)</label>
          <div className="btns">
            {memberIds.map((m) => (
              <button key={m} className={'chip' + (draftSharers.includes(m) ? ' on' : '')}
                onClick={() => toggleSharer(m)}>{userName(m).replace(' (me)', '')}</button>
            ))}
          </div>
          <p className="muted sm" style={{ marginTop: 10 }}>Members who were in the house for the billing period are pre-selected.</p>

          <label>Paid by</label>
          <div className="btns">
            {memberIds.map((m) => (
              <button key={m} className={'chip' + (draft.paidBy === m ? ' on' : '')}
                onClick={() => f('paidBy', m)}>{userName(m).replace(' (me)', '')}</button>
            ))}
          </div>
        </div>

        <div className="s5">
          <div className="card">
            <strong>Preview shares</strong>
            {memberIds.map((m) => (
              <div key={m} className="row"><span>{userName(m)}</span><strong>{RM(shares[m])}</strong></div>
            ))}
            <div className="row"><strong>Total</strong><strong className="pos">{RM(total)}</strong></div>
          </div>
          <div className="actions" style={{ margin: '0 0 18px' }}>
            <button className="btn p" onClick={post} disabled={zeroDays || sharerDaysZero}>Post bill</button>
            <button className="btn d" onClick={() => setDraft(null)}>Discard</button>
          </div>
        </div>

        {isUtil && (
          <div className="card s7">
            <strong>Billing details</strong>
            <label>Billing from</label>
            <input type="date" value={draft.periodFrom} onChange={(e) => f('periodFrom', e.target.value)} />
            <label>Billing to</label>
            <input type="date" value={draft.periodTo} onChange={(e) => f('periodTo', e.target.value)} />
            <label>Due date</label>
            <input type="date" value={draft.dueDate} onChange={(e) => f('dueDate', e.target.value)} />
            <label>{draft.type === 'electricity' ? 'Units (kWh)' : 'Units (m³)'}</label>
            <input type="number" min="0" value={draft.type === 'electricity' ? draft.unitsKwh : draft.unitsM3}
              onChange={(e) => f(draft.type === 'electricity' ? 'unitsKwh' : 'unitsM3', parseFloat(e.target.value) || 0)} />
            <label>Total amount (RM)</label>
            <input type="number" step="0.01" value={(draft.totalSen / 100).toFixed(2)}
              onChange={(e) => f('totalSen', toSen(e.target.value))} />
          </div>
        )}

        {isFuel && (
          <div className="card s7">
            <strong>Fuel details</strong>
            <label>Distance (km)</label>
            <input type="number" min="0" value={draft.km} onChange={(e) => f('km', parseFloat(e.target.value) || 0)} />
            <label>Car efficiency (km/L)</label>
            <input type="number" min="1" step="0.1" value={draft.efficiency} onChange={(e) => f('efficiency', parseFloat(e.target.value) || 1)} />
            <label>Fuel price (RM/L)</label>
            <input type="number" step="0.01" value={(draft.fuelPriceSen / 100).toFixed(2)}
              onChange={(e) => f('fuelPriceSen', toSen(e.target.value))} />
            <div className="row"><strong>Fuel total</strong><strong>{RM(total)}</strong></div>
          </div>
        )}

        {!isFuel && !isUtil && (
          <div className="card s7">
            <strong>Bill details</strong>
            <label>Total amount (RM)</label>
            <input type="number" step="0.01" value={(draft.totalSen / 100).toFixed(2)}
              onChange={(e) => f('totalSen', toSen(e.target.value))} />
            {(draft.type === 'wifi' || draft.type === 'rent') && (
              <>
                <label>Due date</label>
                <input type="date" value={draft.dueDate} onChange={(e) => f('dueDate', e.target.value)} />
              </>
            )}
          </div>
        )}

        <div className="card full">
          <label>Split method</label>
          {isFuel ? (
            <p className="muted sm" style={{ marginTop: 0 }}>Fuel is split by days stayed (who actually used the shared car this period).</p>
          ) : (
            <div className="seg" style={{ margin: 0 }}>
              <button className={draft.mode === 'equal' ? 'on' : ''} onClick={() => setMode('equal')}>Equal</button>
              <button className={draft.mode === 'days' ? 'on' : ''} onClick={() => setMode('days')}>Days stayed</button>
              {draft.type === 'electricity' && (
                <button className={draft.mode === 'ac' ? 'on' : ''} onClick={() => setMode('ac')}>AC vs Non-AC</button>
              )}
            </div>
          )}

          {draft.mode === 'days' && (
            <div>
              <p className="muted sm" style={{ marginTop: 12 }}>Enter each person's days at home this period.</p>
              {memberIds.map((m) => (
                <div key={m} className="row free">
                  <span className="muted">{userName(m)}</span>
                  <input className="num" type="number" min="0"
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
            <div>
              <p className="muted sm" style={{ marginTop: 12 }}>Tick who used the AC, then set weights (default 60 / 40). Weight × days at home.</p>
              <div className="btns">
                {memberIds.map((m) => (
                  <button key={m} className={'chip' + ((draft.acMembers || []).includes(m) ? ' on' : '')}
                    onClick={() => toggleAC(m)}>{userName(m).replace(' (me)', '')}</button>
                ))}
              </div>
              <div className="row free"><span className="muted">AC weight</span>
                <input className="num" type="number" min="1" value={draft.acWeight * 10}
                  onChange={(e) => f('acWeight', Math.max(1, parseInt(e.target.value) || 60) / 10)} /></div>
              <div className="row free"><span className="muted">Non-AC weight</span>
                <input className="num" type="number" min="1" value={draft.nonAcWeight * 10}
                  onChange={(e) => f('nonAcWeight', Math.max(1, parseInt(e.target.value) || 40) / 10)} /></div>
            </div>
          )}
        </div>

        {zeroDays && <div className="full err">All days at home are 0 — cannot split by days. Enter days or use Equal.</div>}
        {sharerDaysZero && <div className="full err">The selected members all have 0 days at home — add days or use Equal.</div>}
      </div>
    </div>
  );
}
