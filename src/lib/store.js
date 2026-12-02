// Pure helpers for group-scoped data. All money is whole sen (integers).
'use client';

import { splitByWeights, splitEqual, daysInclusive, daysUntil, todayISO } from './money.js';

export const ROLE_ADMIN = 'admin';
export const ROLE_MEMBER = 'member';
export const GROUP_TYPES = ['Diploma', 'Degree', 'Other'];

// member records: {userId, role, moveIn, moveOut}
export function activeMembers(group) {
  return group.members.filter((m) => !m.moveOut).map((m) => m.userId);
}
export function allMemberIds(group) {
  return group.members.map((m) => m.userId);
}
export function isActive(group, userId) {
  const m = group.members.find((x) => x.userId === userId);
  return !!m && !m.moveOut;
}
export function memberRecord(group, userId) {
  return group.members.find((x) => x.userId === userId) || null;
}

// ---------- balances (per group) ----------

// Positive = the house owes me (I'm a creditor). Negative = I owe.
export function balances(group) {
  const bal = {};
  allMemberIds(group).forEach((m) => (bal[m] = 0));
  group.receipts.filter((r) => r.posted).forEach((r) => {
    Object.keys(r.shares || {}).forEach((m) => {
      if (m === r.paidBy || !(m in bal)) return;
      bal[m] -= r.shares[m] || 0;
      bal[r.paidBy] += r.shares[m] || 0;
    });
  });
  group.bills.filter((b) => b.posted).forEach((b) => {
    Object.keys(b.shares || {}).forEach((m) => {
      if (m === b.paidBy || !(m in bal)) return;
      bal[m] -= b.shares[m] || 0;
      bal[b.paidBy] += b.shares[m] || 0;
    });
  });
  group.settlements.filter((s) => s.paidByDebtor && s.confirmedByCreditor).forEach((s) => {
    bal[s.from] += s.amountSen;
    bal[s.to] -= s.amountSen;
  });
  return bal;
}

export function myGroupBalance(group, userId) {
  return balances(group)[userId] || 0;
}

// Greedy: largest debtor <-> largest creditor each step.
export function computeSettlements(bal) {
  const debtors = Object.keys(bal).map((m) => ({ m, v: -bal[m] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const creditors = Object.keys(bal).map((m) => ({ m, v: bal[m] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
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

// ---------- receipts ----------

// Item claims + prorated extras (delivery/packaging/tax), among claimers.
export function computeReceiptSharesFor(receipt, memberIds) {
  const itemSub = {};
  memberIds.forEach((m) => (itemSub[m] = 0));
  receipt.items.forEach((it) => {
    const claimers = (it.claimedBy || []).filter((c) => itemSub[c] !== undefined);
    if (claimers.length === 0) return;
    const amt = it.qty * it.unitSen;
    let per;
    if (receipt.sharedMode === 'custom' && receipt.customShares) {
      const ws = claimers.map((c) => receipt.customShares[c] || 1);
      per = splitByWeights(amt, ws);
    } else if (claimers.length > 1) {
      per = splitEqual(amt, claimers.length);
    } else {
      per = splitEqual(amt, 1);
    }
    claimers.forEach((c, idx) => (itemSub[c] += per[idx]));
  });
  const extras = (receipt.deliverySen || 0) + (receipt.packagingSen || 0) + (receipt.taxSen || 0);
  const totalItemSub = memberIds.reduce((a, m) => a + itemSub[m], 0);
  const shares = {};
  if (totalItemSub === 0) {
    memberIds.forEach((m) => (shares[m] = 0));
    return { shares, itemSub, extras, unclaimed: receipt.items.filter((it) => !(it.claimedBy || []).length) };
  }
  memberIds.forEach((m) => {
    shares[m] = itemSub[m] + Math.floor((extras * itemSub[m]) / totalItemSub);
  });
  let left = extras - memberIds.reduce((a, m) => a + (shares[m] - itemSub[m]), 0);
  const rem = memberIds
    .map((m) => ({ m, r: (extras * itemSub[m]) % totalItemSub }))
    .sort((a, b) => b.r - a.r);
  for (let k = 0; k < left; k++) shares[rem[k % memberIds.length].m] += 1;
  return { shares, itemSub, extras, unclaimed: receipt.items.filter((it) => !(it.claimedBy || []).length) };
}

export function receiptTotal(receipt) {
  return (
    receipt.items.reduce((a, it) => a + it.qty * it.unitSen, 0) +
    (receipt.deliverySen || 0) + (receipt.packagingSen || 0) + (receipt.taxSen || 0)
  );
}

// ---------- bills ----------

// Sharers default to members who were active across the bill's period.
export function defaultSharers(group, bill) {
  return group.members
    .filter((m) => {
      if (m.moveOut && bill.periodTo && m.moveOut < bill.periodFrom) return false; // left before period started
      if (bill.periodFrom && m.moveIn > bill.periodTo) return false; // joined after period ended
      return true;
    })
    .map((m) => m.userId);
}

export function computeBillShares(bill, memberIds, daysHome) {
  const sharers = (bill.sharers && bill.sharers.length ? bill.sharers : memberIds);
  let weights;
  if (bill.mode === 'days') {
    weights = sharers.map((m) => daysHome[m] || 0);
  } else if (bill.mode === 'ac') {
    const ac = bill.acMembers || [];
    weights = sharers.map((m) => {
      const days = daysHome[m] || 0;
      return ac.includes(m) ? Math.round(days * (bill.acWeight || 60) / 10) : Math.round(days * (bill.nonAcWeight || 40) / 10);
    });
  } else {
    weights = sharers.map(() => 1);
  }
  const sharesArr = splitByWeights(bill.totalSen, weights);
  const obj = {};
  memberIds.forEach((m) => (obj[m] = 0));
  sharers.forEach((m, i) => (obj[m] = sharesArr[i]));
  return obj;
}

export function billsDueSoon(group) {
  const today = todayISO();
  return group.bills
    .filter((b) => b.type === 'electricity' || b.type === 'water' || b.type === 'wifi')
    .map((b) => ({ ...b, daysLeft: daysUntil(b.dueDate, today) }))
    .filter((b) => b.daysLeft <= 3 && b.daysLeft >= 0 && !b.posted);
}

export function daysLeftInMonth() {
  const d = new Date();
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return end - d.getDate() + 1;
}

// ---------- My Money ----------

// shares/unrepaid across all my groups; personal income/spends from the user
// object; utility reserve from the currently selected group.
export function myMoneySummary(me, myGroups, activeGroup) {
  const myId = me.id || me;
  let myShares = 0;
  let unrepaid = 0;
  myGroups.forEach((g) => {
    const bal = balances(g);
    g.receipts.filter((r) => r.posted).forEach((r) => (myShares += r.shares[myId] || 0));
    g.bills.filter((b) => b.posted).forEach((b) => (myShares += b.shares[myId] || 0));
    unrepaid += Math.max(0, bal[myId] || 0);
  });
  const mySpends = me.personalSpends.reduce((a, s) => a + s.sen, 0);

  let reserve = 0;
  if (activeGroup) {
    const util = activeGroup.bills
      .filter((b) => b.posted && (b.type === 'electricity' || b.type === 'water'))
      .slice(-3);
    if (util.length) {
      const mine = util.reduce((a, b) => a + (b.shares[myId] || 0), 0);
      reserve = Math.round(mine / util.length);
    }
  }

  const income = me.income;
  const daysLeft = daysLeftInMonth();
  const safeSen = income - myShares - mySpends - unrepaid - reserve;
  const safePerDay = Math.floor(safeSen / Math.max(1, daysLeft));

  return { myShares, mySpends, unrepaid, reserve, income, daysLeft, safeSen, safePerDay };
}

export function usageCompare(group, type) {
  const bills = group.bills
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
