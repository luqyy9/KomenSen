'use client';

import React, { useRef, useState } from 'react';
import { RM, toSen } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { auth } from '../../lib/firebase.js';
import { computeReceiptSharesFor, receiptTotal, activeMembers } from '../../lib/store.js';
import Icon from '../../components/Icon.jsx';
import EmptyState from '../../components/EmptyState.jsx';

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
    const posted = group.receipts.filter((r) => r.posted);
    return (
      <div>
        <h2>Receipt</h2><p className="muted">Scan, check, then split.</p>
        <div className="seg">
          <button className={step === 'capture' ? 'on' : ''}>1 Capture</button>
          <button disabled>2 Check</button>
          <button disabled>3 Split</button>
        </div>

        <div className="grid">
          <div className="card s7">
            <label style={{ marginTop: 0 }}>Document type</label>
            <div className="btns">
              <button className={'chip' + (docType === 'restaurant' ? ' on' : '')} onClick={() => setDocType('restaurant')}>Restaurant / shop</button>
              <button className={'chip' + (docType === 'utility' ? ' on' : '')} onClick={() => setDocType('utility')}>Utility bill</button>
            </div>
            <p className="muted sm" style={{ marginTop: 10 }}>
              {docType === 'restaurant'
                ? 'Restaurant receipts are read line by line.'
                : 'Utility bills (TNB, water, internet) are read as one amount.'}
            </p>
            <div className="actions">
              <button className="btn p full" onClick={() => cameraInput.current?.click()}>
                <Icon name="cam" />Take receipt photo
              </button>
              <button className="btn full" onClick={() => fileInput.current?.click()}>
                <Icon name="up" />Upload receipt image
              </button>
              <button className="btn full sm" onClick={startManual}>Enter manually</button>
            </div>

            {ocrState === 'scanning' && <p className="muted sm" style={{ marginTop: 12 }}>Scanning receipt…</p>}
            {ocrState === 'failed' && (
              <div style={{ marginTop: 12 }}>
                <div className="err">{ocrReason}</div>
                <div className="btns" style={{ marginTop: 10 }}>
                  <button className="btn sm" onClick={() => fileInput.current?.click()}>Retry with another image</button>
                  <button className="btn sm" onClick={startManual}>Enter manually</button>
                </div>
              </div>
            )}
          </div>

          <div className="s5">
            <div className="card">
              <strong>Posted receipts</strong>
              {posted.length === 0 && (
                <EmptyState art="receipt" title="No receipts yet">
                  Snap your first receipt and KomenSen will split it for you.
                </EmptyState>
              )}
              {posted.map((r) => (
                <div key={r.id} className="item">
                  <div className="row free"><strong>{r.merchant}</strong><span>{RM(receiptTotal(r))}</span></div>
                  <div className="row free muted sm"><span>Paid by {userName(r.paidBy)}</span><span>{r.date}</span></div>
                  {Object.keys(r.shares || {}).map((m) => (
                    <div key={m} className="row free muted sm"><span>{userName(m)}</span><span>{RM(r.shares[m] || 0)}</span></div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => scan(e.target.files[0])} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => scan(e.target.files[0])} />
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
        <h2>Receipt</h2><p className="muted">Check the scan, then split.</p>
        <div className="seg">
          <button onClick={() => { if (window.confirm('Discard this receipt draft?')) { setDraft(null); setStep('capture'); } }}>1 Capture</button>
          <button className="on">2 Check</button>
          <button disabled>3 Split</button>
        </div>

        <div className="grid">
          <div className="card s5">
            <label style={{ marginTop: 0 }}>Merchant {draft.source === 'ocr' ? (draft.type === 'utility' ? '(utility bill, OCR)' : '(OCR)') : ''}</label>
            <input value={draft.merchant} onChange={(e) => setDraftField('merchant', e.target.value)} />
            <label>Date</label>
            <input type="date" value={draft.date} onChange={(e) => setDraftField('date', e.target.value)} />
          </div>

          <div className="card s7">
            <strong>Charges</strong>
            {CHARGES.map(([k, label]) => (
              <div key={k} className="row">
                <span className="muted">{label}</span>
                <input className="num" type="number" step="0.01" value={(draft[k] / 100).toFixed(2)}
                  onChange={(e) => setDraftField(k, toSen(e.target.value))} aria-label={label} />
              </div>
            ))}
            <div className="row"><strong>Receipt total</strong><strong>{RM(total)}</strong></div>
          </div>

          <div className="card full">
            <strong>Items</strong>
            {draft.items.map((it) => (
              <div key={it.id} className="item">
                <div className="row free">
                  <input value={it.name} onChange={(e) => setItem(it.id, 'name', e.target.value)} aria-label="Item name" style={{ flex: 1 }} />
                  <button className="btn sm d" onClick={() => removeItem(it.id)}>Remove</button>
                </div>
                <div className="row free">
                  <label className="muted sm" style={{ margin: 0 }}>Qty</label>
                  <input className="num" type="number" min="1" style={{ width: 80 }} value={it.qty}
                    onChange={(e) => setItem(it.id, 'qty', Math.max(1, parseInt(e.target.value) || 1))} aria-label="Quantity" />
                  <label className="muted sm" style={{ margin: 0 }}>RM each</label>
                  <input className="num" type="number" step="0.01" min="0" style={{ width: 100 }} value={(it.unitSen / 100).toFixed(2)}
                    onChange={(e) => setItem(it.id, 'unitSen', toSen(e.target.value))} aria-label="Unit price" />
                  <strong>{RM(it.qty * it.unitSen)}</strong>
                </div>
              </div>
            ))}
            <button className="btn full" style={{ marginTop: 8 }} onClick={addItem}>Add item</button>
          </div>

          {statedMismatch && (
            <div className="full">
              <div className="err">
                The scanned total was {RM(statedTotalSen)} but items + charges add up to {RM(total)}.
                Fix the items/charges, or trust the scan and ignore this.
              </div>
            </div>
          )}

          <div className="full actions" style={{ marginTop: 0 }}>
            <button className="btn p" onClick={() => { setStep('assign'); setError(''); }}>Next: who paid and who ate what</button>
            <button className="btn d" onClick={() => { setDraft(null); setStep('capture'); }}>Discard</button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- step: assign items to members + confirm ----------
  return (
    <div>
      <h2>Receipt</h2><p className="muted">Assign items, then post.</p>
      <div className="seg">
        <button onClick={() => { if (window.confirm('Discard this receipt draft?')) { setDraft(null); setStep('capture'); } }}>1 Capture</button>
        <button onClick={() => setStep('review')}>2 Check</button>
        <button className="on">3 Split</button>
      </div>

      <div className="grid">
        <div className="card s7">
          <label style={{ marginTop: 0 }}>Paid by</label>
          <div className="btns">
            {memberIds.map((m) => (
              <button key={m} className={'chip' + (draft.paidBy === m ? ' on' : '')}
                onClick={() => setDraftField('paidBy', m)}>{userName(m)}</button>
            ))}
          </div>
        </div>

        <div className="card s5">
          <strong>Who owes what</strong>
          {memberIds.map((m) => (
            <div key={m} className="row"><span>{userName(m)}</span><strong>{RM(calc.shares[m])}</strong></div>
          ))}
          <div className="row"><strong>Total</strong><strong className="pos">{RM(total)}</strong></div>
        </div>

        <div className="card full">
          <strong>Assign items</strong>
          <p className="muted sm">Tap a name to assign. Several names split the item.</p>
          {draft.items.map((it) => (
            <div key={it.id} className="item">
              <div className="row free"><strong>{it.name}</strong><span>{RM(it.qty * it.unitSen)}</span></div>
              <div className="btns" style={{ marginTop: 8 }}>
                {memberIds.map((m) => (
                  <button key={m} className={'chip' + ((it.claimedBy || []).includes(m) ? ' on' : '')}
                    onClick={() => toggleClaim(it.id, m)}>{userName(m).replace(' (me)', '')}</button>
                ))}
                <button className="btn sm" onClick={() => claimEveryone(it.id)}>Select everyone</button>
              </div>

              {(it.claimedBy || []).length > 1 && (
                <div style={{ marginTop: 10 }}>
                  <div className="seg" style={{ margin: 0 }}>
                    <button className={!it.customAmounts ? 'on' : ''}
                      onClick={() => setItem(it.id, 'customAmounts', undefined)}>Split equal</button>
                    <button className={it.customAmounts ? 'on' : ''}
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
                        <div key={c} className="row free">
                          <span className="muted">{userName(c).replace(' (me)', '')}</span>
                          <input className="num" type="number" step="0.01" min="0"
                            value={((it.customAmounts[c] || 0) / 100).toFixed(2)}
                            onChange={(e) => setCustomAmount(it.id, c, toSen(e.target.value))} />
                        </div>
                      ))}
                      {it.claimedBy.reduce((a, c) => a + (it.customAmounts[c] || 0), 0) !== it.qty * it.unitSen && (
                        <div className="err">Custom amounts must add up to {RM(it.qty * it.unitSen)}.</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          <h3 style={{ marginTop: 8 }}>Shared items mode (non-item defaults)</h3>
          <div className="seg" style={{ margin: 0 }}>
            <button className={draft.sharedMode === 'equal' ? 'on' : ''}
              onClick={() => setDraftField('sharedMode', 'equal')}>Split equal</button>
            <button className={draft.sharedMode === 'custom' ? 'on' : ''}
              onClick={() => setDraftField('sharedMode', 'custom')}>Custom shares</button>
          </div>
          {draft.sharedMode === 'custom' && (
            <div>
              {memberIds.map((m) => (
                <div key={m} className="row free">
                  <span className="muted">{userName(m).replace(' (me)', '')}</span>
                  <input className="num" type="number" min="1" value={draft.customShares[m] || 1}
                    onChange={(e) => setDraft((d) => ({ ...d, customShares: { ...d.customShares, [m]: Math.max(1, parseInt(e.target.value) || 1) } }))} />
                </div>
              ))}
            </div>
          )}
          <p className="muted sm" style={{ marginTop: 10 }}>Tax, service charge, discount and rounding are prorated by each person's item subtotal.</p>
        </div>

        {error && <div className="full err">{error}</div>}
        {unclaimed.length > 0 && (
          <div className="full err">{unclaimed.length} item(s) unassigned — every item needs at least one member.</div>
        )}

        <div className="full actions" style={{ marginTop: 0 }}>
          <button className="btn p" onClick={post} disabled={unclaimed.length > 0 || totalMismatch}>Post receipt</button>
          <button className="btn" onClick={() => setStep('review')}>Back to items</button>
          <button className="btn d" onClick={() => { setDraft(null); setStep('capture'); }}>Discard</button>
        </div>
      </div>
    </div>
  );
}
