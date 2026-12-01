'use client';

import { splitByWeights, splitEqual, daysInclusive, daysUntil, todayISO } from './money.js';

const KEY = 'selfduit_v1';

export const MEMBERS = ['A', 'B', 'C'];
export const ME = 'A';

function seed() {
  const today = todayISO();
  return {
    members: MEMBERS,
    me: ME,
    // days each member stayed home in current billing period (for Days Stayed / AC split)
    daysHome: { A: 30, B: 30, C: 18 },
    activeMembers: MEMBERS,
    receipts: [
      {
        id: 'r1', merchant: 'GrabFood - Nasi Kandar', paidBy: 'A', posted: true, date: today,
        items: [
          { id: 'i1', name: 'Nasi kandar ayam', qty: 1, unitSen: 2700, claimedBy: ['A'] },
          { id: 'i2', name: 'Mee goreng', qty: 1, unitSen: 2100, claimedBy: ['B'] },
          { id: 'i3', name: 'Teh ais x2', qty: 2, unitSen: 600, claimedBy: ['C'] },
        ],
        deliverySen: 960, packagingSen: 0, taxSen: 0,
        shares: { A: 3132, B: 2436, C: 1392 },
      },
    ],
    bills: [
      {
        id: 'b1', type: 'electricity', paidBy: 'B', posted: true, date: today,
        periodFrom: today, periodTo: today, dueDate: today, unitsKwh: 210,
        totalSen: 12000, mode: 'days',
        weights: { A: 30, B: 30, C: 18 },
        shares: { A: 4616, B: 4615, C: 2769 },
      },
    ],
    settlements: [], // {id, from, to, amountSen, paidByDebtor: bool, confirmedByCreditor: bool}
    income: 80000, // monthly allowance + part-time, sen
    personalSpends: [], // {id, name, sen, date, category}
    fuel: { sharedCar: true, km: 0, efficiency: 12, fuelPriceSen: 205 }, // per litre RM2.05
  };
}

export function load() {
  // Server prerender has no localStorage — fall back to seed data
  if (typeof window === 'undefined') return seed();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* fall through */ }
  const s = seed();
  save(s);
  return s;
}

export function save(state) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function resetDemo() {
  localStorage.removeItem(KEY);
  location.reload();
}

// ---------- derived data ----------

export function balances(state) {
  // Positive = the house owes me (I'm a creditor). Negative = I owe.
  const bal = {};
  MEMBERS.forEach((m) => (bal[m] = 0));
  state.receipts.filter((r) => r.posted).forEach((r) => {
    MEMBERS.forEach((m) => {
      if (m === r.paidBy) return;
      bal[m] -= r.shares[m] || 0;
      bal[r.paidBy] += r.shares[m] || 0;
    });
  });
  state.bills.filter((b) => b.posted).forEach((b) => {
    MEMBERS.forEach((m) => {
      if (m === b.paidBy) return;
      bal[m] -= b.shares[m] || 0;
      bal[b.paidBy] += b.shares[m] || 0;
    });
  });
  // settled transfers reduce balances
  state.settlements.filter((s) => s.paidByDebtor && s.confirmedByCreditor).forEach((s) => {
    bal[s.from] += s.amountSen;
    bal[s.to] -= s.amountSen;
  });
  return bal;
}

// Greedy: largest debtor <-> largest creditor each step (minimizes number of transfers)
export function computeSettlements(bal) {
  const debtors = MEMBERS.map((m) => ({ m, v: -bal[m] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const creditors = MEMBERS.map((m) => ({ m, v: bal[m] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const out = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i], c = creditors[j];
    const amt = Math.min(d.v, c.v);
    if (amt > 0) out.push({ from: d.m, to: c.m, amountSen: amt });
    d.v -= amt; c.v -= amt;
    if (d.v === 0) i++;
    if (c.v === 0) j++;
  }
  return out;
}

// Receipt share computation: item claims + prorated extras (delivery/packaging/tax)
export function computeReceiptShares(receipt) {
  const members = MEMBERS;
  const itemSub = {};
  members.forEach((m) => (itemSub[m] = 0));
  receipt.items.forEach((it) => {
    const claimers = it.claimedBy || [];
    if (claimers.length === 0) return;
    let per;
    if (receipt.sharedMode === 'custom' && receipt.customShares) {
      // custom shares apply only among claimers, in member order
      const ws = claimers.map((c) => receipt.customShares[c] || 1);
      const amt = it.qty * it.unitSen;
      per = splitByWeights(amt, ws);
    } else if (receipt.sharedMode && claimers.length > 1) {
      per = splitEqual(amt ?? it.qty * it.unitSen, claimers.length);
    } else {
      const amt = it.qty * it.unitSen;
      per = splitEqual(amt, claimers.length);
    }
    claimers.forEach((c, idx) => (itemSub[c] += per[idx]));
  });
  const extras = (receipt.deliverySen || 0) + (receipt.packagingSen || 0) + (receipt.taxSen || 0);
  const totalItemSub = members.reduce((a, m) => a + itemSub[m], 0);
  const shares = {};
  if (totalItemSub === 0) {
    members.forEach((m) => (shares[m] = 0));
    return { shares, itemSub, extras, unclaimed: receipt.items.filter((it) => !(it.claimedBy || []).length) };
  }
  members.forEach((m) => {
    const w = itemSub[m];
    shares[m] = itemSub[m] + Math.floor((extras * w) / totalItemSub);
  });
  // leftover extras by remainder, tie order A,B,C
  let left = extras - members.reduce((a, m) => a + (shares[m] - itemSub[m]), 0);
  const rem = members
    .map((m) => ({ m, r: (extras * itemSub[m]) % totalItemSub }))
    .sort((a, b) => b.r - a.r);
  for (let k = 0; k < left; k++) shares[rem[k % members.length].m] += 1;
  return { shares, itemSub, extras, unclaimed: receipt.items.filter((it) => !(it.claimedBy || []).length) };
}

export function receiptTotal(receipt) {
  return (
    receipt.items.reduce((a, it) => a + it.qty * it.unitSen, 0) +
    (receipt.deliverySen || 0) + (receipt.packagingSen || 0) + (receipt.taxSen || 0)
  );
}

// Bill share computation for the three modes, among the bill's sharers only
export function computeBillShares(bill, state) {
  const sharers = (bill.sharers && bill.sharers.length ? bill.sharers : MEMBERS);
  let weights;
  if (bill.mode === 'equal') {
    weights = sharers.map(() => 1);
  } else if (bill.mode === 'days') {
    weights = sharers.map((m) => state.daysHome[m] || 0);
  } else if (bill.mode === 'ac') {
    const ac = bill.acMembers || [];
    weights = sharers.map((m) => {
      const days = state.daysHome[m] || 0;
      return ac.includes(m) ? Math.round(days * (bill.acWeight || 60) / 10) : Math.round(days * (bill.nonAcWeight || 40) / 10);
    });
  }
  const shares = splitByWeights(bill.totalSen, weights);
  const obj = {};
  MEMBERS.forEach((m) => (obj[m] = 0));
  sharers.forEach((m, i) => (obj[m] = shares[i]));
  return obj;
}

export function billsDueSoon(state) {
  const today = todayISO();
  return state.bills
    .filter((b) => b.type === 'electricity' || b.type === 'water' || b.type === 'wifi')
    .map((b) => ({ ...b, daysLeft: daysUntil(b.dueDate, today) }))
    .filter((b) => b.daysLeft <= 3 && b.daysLeft >= 0 && !b.posted);
}

export function daysLeftInMonth() {
  const d = new Date();
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return end - d.getDate() + 1;
}

export function myMoneySummary(state) {
  const me = state.me;
  const postedShares = [
    ...state.receipts.filter((r) => r.posted).map((r) => r.shares[me] || 0),
    ...state.bills.filter((b) => b.posted).map((b) => b.shares[me] || 0),
  ];
  const myShares = postedShares.reduce((a, b) => a + b, 0);
  const mySpends = state.personalSpends.reduce((a, s) => a + s.sen, 0);

  // money I paid for others not yet repaid
  const bal = balances(state);
  const unrepaid = Math.max(0, bal[me]); // others owe me

  // utility reserve: average of last 3 posted utility bills
  const util = state.bills
    .filter((b) => b.posted && (b.type === 'electricity' || b.type === 'water'))
    .slice(-3);
  let reserve = 0;
  if (util.length) {
    const mine = util.reduce((a, b) => a + (b.shares[me] || 0), 0);
    reserve = Math.round(mine / util.length);
  }

  const income = state.income;
  const daysLeft = daysLeftInMonth();
  const safeSen = income - myShares - mySpends - unrepaid - reserve;
  const safePerDay = Math.floor(safeSen / Math.max(1, daysLeft));

  return { myShares, mySpends, unrepaid, reserve, income, daysLeft, safeSen, safePerDay };
}

// usage comparison between last two bills of same type
export function usageCompare(state, type) {
  const bills = state.bills
    .filter((b) => b.posted && b.type === type && (b.unitsKwh || b.unitsM3))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (bills.length < 2) return null;
  const prev = bills[bills.length - 2], cur = bills[bills.length - 1];
  const p = prev.unitsKwh || prev.unitsM3;
  const c = cur.unitsKwh || cur.unitsM3;
  if (!p) return null;
  const rise = (c - p) / p;
  return { prev, cur, p, c, risePct: Math.round(rise * 100), alert: rise >= 0.2 };
}

export { daysInclusive, daysUntil, todayISO };
