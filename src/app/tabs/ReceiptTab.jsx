'use client';

import React, { useRef, useState } from 'react';
import { RM, toSen } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { auth } from '../../lib/firebase.js';
import { computeReceiptSharesFor, receiptTotal, activeMembers } from '../../lib/store.js';

function newItem() {
  return { id: 'i' + Math.random().toString(36).slice(2, 7), name: 'New item', qty: 1, unitSen: 0, claimedBy: [] };
}

function newReceipt(group, me, parsed, docType) {
  // From OCR when available, otherwise a blank manual draft.
  const fromOcr = parsed && !parsed.unreadable;
  return {
    id: db.uid('r'),
    merchant: fromOcr ? (parsed.merchant || '') : '',
    paidBy: me.id,
    date: (fromOcr && parsed.date) || new Date().toISOString().slice(0, 10),
    items: (fromOcr ? parsed.items.map((it) => ({
      id: 'i' + Math.random().toString(36).slice(2, 7),
      name: it.name, qty: it.qty, unitSen: it.unitSen, claimedBy: [],
    })) : [newItem()]),
    deliverySen: 0,
    packagingSen: 0,
    taxSen: fromOcr ? (parsed.taxSen || 0) : 0,
    serviceSen: fromOcr ? (parsed.serviceSen || 0) : 0,
    discountSen: fromOcr ? (parsed.discountSen || 0) : 0,
    roundingSen: fromOcr ? (parsed.roundingSen || 0) : 0,
    source: fromOcr ? 'ocr' : 'manual',
    type: docType || 'restaurant',
    ocrConfidence: fromOcr ? parsed.confidence : null,
    sharedMode: 'equal',
    customShares: {},
    posted: false,
  };
}

// Charge rows shown in the review screen.
const CHARGES = [
  ['deliverySen', 'Delivery'],
  ['packagingSen', 'Packaging'],
  ['taxSen', 'Tax (SST)'],
  ['serviceSen', 'Service charge'],
  ['discountSen', 'Discount (−)'],
  ['roundingSen', 'Rounding'],
];

export default function ReceiptTab({ me, group, refresh }) {
  const [draft, setDraft] = useState(null);
  const [step, setStep] = useState('capture'); // capture | review | assign
  const [error, setError] = useState('');
  const [ocrState, setOcrState] = useState('idle'); // idle | scanning | failed
  const [ocrReason, setOcrReason] = useState('');
  const [statedTotalSen, setStatedTotalSen] = useState(null); // OCR total, for the mismatch warning
  const [docType, setDocType] = useState('restaurant'); // restaurant | utility
  const fileInput = useRef(null);
  const cameraInput = useRef(null);

  const memberIds = activeMembers(group); // drafts split among active members only
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  // ---------- capture: upload → OCR → parse ----------

  const scan = async (file) => {
    if (!file) return;
    setError('');
    setOcrState('scanning');
    setOcrReason('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setOcrState('failed');
        setOcrReason('Please sign in to scan receipts.');
        return;
      }
      const form = new FormData();
      form.append('file', file);
      form.append('type', docType);
      const res = await fetch('/api/ocr', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: form,
      });
      const json = await res.json();
      if (!res.ok) {
        setOcrState('failed');
        setOcrReason(json.error || 'OCR failed.');
        return;
      }
      const { parsed, mismatch } = json;
      if (parsed.unreadable) {
        setOcrState('failed');
        setOcrReason(parsed.reason || 'Could not read this receipt.');
        return;
      }
      setStatedTotalSen(parsed.totalSen != null ? parsed.totalSen : mismatch ? mismatch.totalSen : null);
      setDraft(newReceipt(group, me, parsed, docType));
      setStep('review');
      setOcrState('idle');
    } catch {
      setOcrState('failed');
      setOcrReason('Could not reach the app server. Is it running?');
    }
  };

  const startManual = () => {
    setError('');
    setStatedTotalSen(null);
    setDraft(newReceipt(group, me, null, docType));
    setStep('review');
    setOcrState('idle');
  };

  if (!draft) {
    return (
      <div>
        <h2>Receipt</h2>
        <div className="row btnrow">
          <button className={'btn pick' + (docType === 'restaurant' ? ' selected' : '')}
            onClick={() => setDocType('restaurant')}>🍽 Restaurant / shop</button>
          <button className={'btn pick' + (docType === 'utility' ? ' selected' : '')}
            onClick={() => setDocType('utility')}>💡 Utility bill</button>
        </div>
        <p className="muted small">
          {docType === 'restaurant'
            ? 'Restaurant receipts: items, tax and charges are read line by line.'
            : 'Utility bills (TNB, water, internet): the amount due is read and split as one bill.'}
        </p>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => scan(e.target.files[0])} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => scan(e.target.files[0])} />
        <button className="btn big" onClick={() => cameraInput.current?.click()}>📷 Take receipt photo</button>
        <button className="btn ghost big" onClick={() => fileInput.current?.click()}>🖼 Upload receipt image</button>

        {ocrState === 'scanning' && <p className="muted small">Scanning receipt…</p>}
        {ocrState === 'failed' && (
          <div className="card">
            <div className="error">{ocrReason}</div>
            <div className="row btnrow">
              <button className="btn small" onClick={() => fileInput.current?.click()}>🔁 Retry with another image</button>
              <button className="btn ghost small" onClick={startManual}>✍ Enter manually</button>
            </div>
          </div>
        )}

        <p className="muted small">Snap the receipt and OCR lists the items, tax, service charge, discount and rounding for you to review. Blurry photo? Retry or type it in.</p>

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
  const statedMismatch = statedTotalSen != null && total !== statedTotalSen;

  const setDraftField = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const setItem = (id, k, v) =>
    setDraft((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, [k]: v } : it)) }));
  const toggleClaim = (id, m) =>
    setDraft((d) => ({
      ...d,
      items: d.items.map((it) => {
        if (it.id !== id) return it;
        const cur = it.claimedBy || [];
        const next = { ...it, claimedBy: cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m] };
        if (next.claimedBy.length < 2) delete next.customAmounts; // custom split only meaningful when shared
        return next;
      }),
    }));
  const claimEveryone = (id) =>
    setDraft((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, claimedBy: [...memberIds] } : it)) }));
  const setCustomAmount = (id, m, sen) =>
    setDraft((d) => ({
      ...d,
      items: d.items.map((it) => (it.id === id ? { ...it, customAmounts: { ...(it.customAmounts || {}), [m]: sen } } : it)),
    }));

  const addItem = () => setDraft((d) => ({ ...d, items: [...d.items, newItem()] }));
  const removeItem = (id) => setDraft((d) => ({ ...d, items: d.items.filter((it) => it.id !== id) }));

  const post = async () => {
    if (unclaimed.length > 0) { setError('Some items are not claimed by anyone.'); return; }
    if (totalMismatch) { setError(`Shares (${RM(claimedSum)}) do not match receipt total (${RM(total)}).`); return; }
    const g = await db.getGroup(group.id);
    g.receipts.push({ ...draft, posted: true, shares: calc.shares });
    await db.saveGroup(g);
    setDraft(null);
    setStep('capture');
    refresh();
  };

  // ---------- step: review items and charges ----------
  if (step === 'review') {
    return (
      <div>
        <h2>Receipt — check the scan</h2>
        <div className="card">
          <label>Merchant {draft.source === 'ocr' ? (draft.type === 'utility' ? '(utility bill, OCR)' : '(OCR)') : ''}</label>
          <input value={draft.merchant} onChange={(e) => setDraftField('merchant', e.target.value)} />
          <label>Date</label>
          <input type="date" value={draft.date} onChange={(e) => setDraftField('date', e.target.value)} />
        </div>

        <h3>Items</h3>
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
              <span className="muted small">{RM(it.qty * it.unitSen)}</span>
            </div>
          </div>
        ))}
        <button className="btn big" onClick={addItem}>+ Add item</button>

        <h3>Charges</h3>
        <div className="card">
          {CHARGES.map(([k, label]) => (
            <div key={k} className="row">
              <label className="inline">{label} RM</label>
              <input type="number" step="0.01" value={(draft[k] / 100).toFixed(2)}
                onChange={(e) => setDraftField(k, toSen(e.target.value))} className="narrow" />
            </div>
          ))}
          <div className="row"><strong>Receipt total</strong><strong>{RM(total)}</strong></div>
        </div>

        {statedMismatch && (
          <div className="error">
            ⚠ The scanned total was {RM(statedTotalSen)} but items + charges add up to {RM(total)}.
            Fix the items/charges, or trust the scan and ignore this.
          </div>
        )}

        <button className="btn big" onClick={() => { setStep('assign'); setError(''); }}>Next: who paid &amp; who ate what →</button>
        <button className="btn ghost big" onClick={() => { setDraft(null); setStep('capture'); }}>Discard</button>
      </div>
    );
  }

  // ---------- step: assign items to members + confirm ----------
  return (
    <div>
      <h2>Receipt — split it</h2>
      <div className="card">
        <label>Paid by</label>
        <div className="row btnrow">
          {memberIds.map((m) => (
            <button key={m} className={'btn pick' + (draft.paidBy === m ? ' selected' : '')}
              onClick={() => setDraftField('paidBy', m)}>{userName(m)}</button>
          ))}
        </div>
      </div>

      <h3>Items (tap member to assign)</h3>
      {draft.items.map((it) => (
        <div key={it.id} className="card">
          <div className="row">
            <span className="grow"><strong>{it.name}</strong></span>
            <span>{RM(it.qty * it.unitSen)}</span>
          </div>
          <div className="row btnrow wrap">
            {memberIds.map((m) => (
              <button key={m}
                className={'btn pick' + ((it.claimedBy || []).includes(m) ? ' selected' : '')}
                onClick={() => toggleClaim(it.id, m)}>{userName(m)}</button>
            ))}
            <button className="btn ghost small" onClick={() => claimEveryone(it.id)}>Select everyone</button>
          </div>
          {(it.claimedBy || []).length > 1 && (
            <div className="card">
              <div className="row small muted"><span>Split shared item</span></div>
              <div className="row btnrow">
                <button className={'btn pick' + (!it.customAmounts ? ' selected' : '')}
                  onClick={() => setItem(it.id, 'customAmounts', undefined)}>Equal</button>
                <button className={'btn pick' + (it.customAmounts ? ' selected' : '')}
                  onClick={() => {
                    const per = Math.floor((it.qty * it.unitSen) / it.claimedBy.length);
                    const amounts = {};
                    it.claimedBy.forEach((c, i) => (amounts[c] = i === 0 ? it.qty * it.unitSen - per * (it.claimedBy.length - 1) : per));
                    setItem(it.id, 'customAmounts', amounts);
                  }}>Custom RM</button>
              </div>
              {it.customAmounts && (
                <div>
                  {it.claimedBy.map((c) => (
                    <div key={c} className="row">
                      <span>{userName(c)}</span>
                      <input type="number" step="0.01" min="0" className="narrow"
                        value={((it.customAmounts[c] || 0) / 100).toFixed(2)}
                        onChange={(e) => setCustomAmount(it.id, c, toSen(e.target.value))} />
                    </div>
                  ))}
                  {it.claimedBy.reduce((a, c) => a + (it.customAmounts[c] || 0), 0) !== it.qty * it.unitSen && (
                    <div className="error">Custom amounts must add up to {RM(it.qty * it.unitSen)}.</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ))}

      <h3>Shared items mode (non-item defaults)</h3>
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
      <p className="muted small">Tax, service charge, discount and rounding are prorated by each person's item subtotal.</p>

      <h3>Who owes what</h3>
      <div className="card">
        {memberIds.map((m) => (
          <div key={m} className="row"><span>{userName(m)}</span><strong>{RM(calc.shares[m])}</strong></div>
        ))}
        <div className="row"><strong>Total</strong><strong>{RM(total)}</strong></div>
      </div>

      {error && <div className="error">{error}</div>}
      {unclaimed.length > 0 && (
        <div className="error">{unclaimed.length} item(s) unassigned — every item needs at least one member.</div>
      )}

      <button className="btn big" onClick={post} disabled={unclaimed.length > 0 || totalMismatch}>
        Post receipt
      </button>
      <button className="btn ghost big" onClick={() => setStep('review')}>← Back to items</button>
      <button className="btn ghost big" onClick={() => { setDraft(null); setStep('capture'); }}>Discard</button>
    </div>
  );
}
