'use client';

import React, { useState } from 'react';
import { RM, toSen } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { computeReceiptSharesFor, receiptTotal, activeMembers } from '../../lib/store.js';

function newReceipt(group, me) {
  // Simulated OCR output
  return {
    id: 'r' + Date.now(),
    merchant: 'GrabFood - Nasi Kandar Pulau',
    paidBy: me.id,
    date: new Date().toISOString().slice(0, 10),
    items: [
      { id: 'i' + Math.random().toString(36).slice(2, 7), name: 'Nasi kandar ayam', qty: 1, unitSen: 2700, claimedBy: [] },
      { id: 'i' + Math.random().toString(36).slice(2, 7), name: 'Mee goreng', qty: 1, unitSen: 2100, claimedBy: [] },
      { id: 'i' + Math.random().toString(36).slice(2, 7), name: 'Teh ais', qty: 2, unitSen: 600, claimedBy: [] },
    ],
    deliverySen: 960,
    packagingSen: 200,
    taxSen: 0,
    sharedMode: 'equal',
    customShares: {},
    posted: false,
  };
}

export default function ReceiptTab({ me, group, refresh }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');

  const memberIds = activeMembers(group); // drafts split among active members only
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  const startNew = () => { setDraft(newReceipt(group, me)); setError(''); };

  if (!draft) {
    return (
      <div>
        <h2>Receipt</h2>
        <button className="btn big" onClick={startNew}>📷 Upload receipt photo</button>
        <p className="muted small">OCR is simulated in this prototype — a sample receipt with merchant, items, delivery, packaging and tax is extracted for you to edit.</p>
        <h3>Posted receipts</h3>
        {group.receipts.filter((r) => r.posted).length === 0 && <p className="muted small">None yet.</p>}
        {group.receipts.filter((r) => r.posted).map((r) => (
          <div key={r.id} className="card">
            <div className="row"><strong>{r.merchant}</strong><span>{RM(receiptTotal(r))}</span></div>
            <div className="row muted small"><span>Paid by {userName(r.paidBy)}</span><span>{r.date}</span></div>
            {Object.keys(r.shares || {}).map((m) => (
              <div key={m} className="row small"><span>{userName(m)}</span><span>{RM(r.shares[m] || 0)}</span></div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  const calc = computeReceiptSharesFor(draft, memberIds);
  const total = receiptTotal(draft);
  const claimedSum = memberIds.reduce((a, m) => a + calc.shares[m], 0);
  const unclaimed = calc.unclaimed;
  const totalMismatch = claimedSum !== total;

  const setDraftField = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const setItem = (id, k, v) =>
    setDraft((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, [k]: v } : it)) }));
  const toggleClaim = (id, m) =>
    setDraft((d) => ({
      ...d,
      items: d.items.map((it) => {
        if (it.id !== id) return it;
        const cur = it.claimedBy || [];
        return { ...it, claimedBy: cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m] };
      }),
    }));

  const addItem = () =>
    setDraft((d) => ({
      ...d,
      items: [...d.items, { id: 'i' + Math.random().toString(36).slice(2, 7), name: 'New item', qty: 1, unitSen: 0, claimedBy: [] }],
    }));

  const removeItem = (id) => setDraft((d) => ({ ...d, items: d.items.filter((it) => it.id !== id) }));

  const post = async () => {
    if (unclaimed.length > 0) { setError('Some items are not claimed by anyone.'); return; }
    if (totalMismatch) { setError(`Shares (${RM(claimedSum)}) do not match receipt total (${RM(total)}).`); return; }
    const g = await db.getGroup(group.id);
    g.receipts.push({ ...draft, posted: true, shares: calc.shares });
    await db.saveGroup(g);
    setDraft(null);
    refresh();
  };

  return (
    <div>
      <h2>Receipt (draft)</h2>
      <div className="card">
        <label>Merchant (OCR)</label>
        <input value={draft.merchant} onChange={(e) => setDraftField('merchant', e.target.value)} />
        <label>Paid by</label>
        <div className="row btnrow">
          {memberIds.map((m) => (
            <button key={m} className={'btn pick' + (draft.paidBy === m ? ' selected' : '')}
              onClick={() => setDraftField('paidBy', m)}>{userName(m)}</button>
          ))}
        </div>
      </div>

      <h3>Items (tap member to claim)</h3>
      {draft.items.map((it) => (
        <div key={it.id} className="card">
          <div className="row">
            <input value={it.name} onChange={(e) => setItem(it.id, 'name', e.target.value)} className="grow" />
            <button className="btn ghost small" onClick={() => removeItem(it.id)}>✕</button>
          </div>
          <div className="row">
            <label className="inline">Qty</label>
            <input type="number" min="1" value={it.qty}
              onChange={(e) => setItem(it.id, 'qty', Math.max(1, parseInt(e.target.value) || 1))} className="narrow" />
            <label className="inline">RM</label>
            <input type="number" step="0.01" min="0" value={(it.unitSen / 100).toFixed(2)}
              onChange={(e) => setItem(it.id, 'unitSen', toSen(e.target.value))} className="narrow" />
          </div>
          <div className="row btnrow">
            {memberIds.map((m) => (
              <button key={m}
                className={'btn pick' + ((it.claimedBy || []).includes(m) ? ' selected' : '')}
                onClick={() => toggleClaim(it.id, m)}>{userName(m)}</button>
            ))}
          </div>
        </div>
      ))}
      <button className="btn big" onClick={addItem}>+ Add item</button>

      <h3>Extras</h3>
      <div className="card">
        <div className="row"><label className="inline">Delivery RM</label>
          <input type="number" step="0.01" value={(draft.deliverySen / 100).toFixed(2)}
            onChange={(e) => setDraftField('deliverySen', toSen(e.target.value))} className="narrow" /></div>
        <div className="row"><label className="inline">Packaging RM</label>
          <input type="number" step="0.01" value={(draft.packagingSen / 100).toFixed(2)}
            onChange={(e) => setDraftField('packagingSen', toSen(e.target.value))} className="narrow" /></div>
        <div className="row"><label className="inline">Tax RM</label>
          <input type="number" step="0.01" value={(draft.taxSen / 100).toFixed(2)}
            onChange={(e) => setDraftField('taxSen', toSen(e.target.value))} className="narrow" /></div>
      </div>

      <h3>Shared items mode</h3>
      <div className="row btnrow">
        <button className={'btn pick' + (draft.sharedMode === 'equal' ? ' selected' : '')}
          onClick={() => setDraftField('sharedMode', 'equal')}>Split equal</button>
        <button className={'btn pick' + (draft.sharedMode === 'custom' ? ' selected' : '')}
          onClick={() => setDraftField('sharedMode', 'custom')}>Custom shares</button>
      </div>
      {draft.sharedMode === 'custom' && (
        <div className="card">
          {memberIds.map((m) => (
            <div key={m} className="row">
              <span>{userName(m)}</span>
              <input type="number" min="1" className="narrow" value={draft.customShares[m] || 1}
                onChange={(e) => setDraft((d) => ({ ...d, customShares: { ...d.customShares, [m]: Math.max(1, parseInt(e.target.value) || 1) } }))} />
            </div>
          ))}
        </div>
      )}
      <p className="muted small">Delivery, packaging and tax are prorated by each person's item subtotal.</p>

      <h3>Preview</h3>
      <div className="card">
        {memberIds.map((m) => (
          <div key={m} className="row"><span>{userName(m)}</span><strong>{RM(calc.shares[m])}</strong></div>
        ))}
        <div className="row"><strong>Total</strong><strong>{RM(total)}</strong></div>
        <div className="row"><span className="muted small">Claimed total</span><span className="muted small">{RM(claimedSum)}</span></div>
      </div>

      {error && <div className="error">{error}</div>}
      {unclaimed.length > 0 && (
        <div className="error">{unclaimed.length} item(s) unclaimed — every item needs at least one member.</div>
      )}

      <button className="btn big" onClick={post} disabled={unclaimed.length > 0 || totalMismatch}>
        Post receipt
      </button>
      <button className="btn ghost big" onClick={() => setDraft(null)}>Discard</button>
    </div>
  );
}
