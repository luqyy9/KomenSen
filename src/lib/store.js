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

// Split a signed charge (tax, service, discount, rounding) across members in
// proportion to their item subtotals, with largest-remainder distribution so
// the parts always sum to the charge exactly. Members with no items get 0.
export function prorateCharge(chargeSen, itemSub, memberIds) {
  const out = {};
  memberIds.forEach((m) => (out[m] = 0));
  const totalItemSub = memberIds.reduce((a, m) => a + itemSub[m], 0);
  if (chargeSen === 0 || totalItemSub === 0) return out;
  memberIds.forEach((m) => (out[m] = Math.floor((chargeSen * itemSub[m]) / totalItemSub)));
  let left = chargeSen - memberIds.reduce((a, m) => a + out[m], 0);
  if (left > 0) {
    const rem = memberIds
      .map((m) => ({ m, r: (chargeSen * itemSub[m]) % totalItemSub }))
      .sort((a, b) => b.r - a.r);
    for (let k = 0; k < left; k++) out[rem[k % memberIds.length].m] += 1;
  } else if (left < 0) {
    // Negative remainder (discount larger than the floored parts): take the
    // extra sen back from the smallest remainders first.
    const rem = memberIds
      .map((m) => ({ m, r: (chargeSen * itemSub[m]) % totalItemSub }))
      .sort((a, b) => a.r - b.r);
    for (let k = 0; k < -left; k++) out[rem[k % memberIds.length].m] -= 1;
  }
  return out;
}

// Item claims + prorated charges. Positive charges (delivery, packaging, tax,
// service, rounding) are added; discount is subtracted. Shares always sum
// exactly to receiptTotal(receipt).
export function computeReceiptSharesFor(receipt, memberIds) {
  const itemSub = {};
  memberIds.forEach((m) => (itemSub[m] = 0));
  receipt.items.forEach((it) => {
    const claimers = (it.claimedBy || []).filter((c) => itemSub[c] !== undefined);
    if (claimers.length === 0) return;
    const amt = it.qty * it.unitSen;
    let per;
    if (it.customAmounts && claimers.length > 1) {
      // Per-item custom amounts (sen) take precedence over sharedMode.
      per = claimers.map((c) => it.customAmounts[c] || 0);
    } else if (receipt.sharedMode === 'custom' && receipt.customShares) {
      const ws = claimers.map((c) => receipt.customShares[c] || 1);
      per = splitByWeights(amt, ws);
    } else if (claimers.length > 1) {
      per = splitEqual(amt, claimers.length);
    } else {
      per = splitEqual(amt, 1);
    }
    claimers.forEach((c, idx) => (itemSub[c] += per[idx]));
  });
  const charges = (receipt.deliverySen || 0) + (receipt.packagingSen || 0) + (receipt.taxSen || 0)
    + (receipt.serviceSen || 0) + (receipt.roundingSen || 0) - (receipt.discountSen || 0);
  const totalItemSub = memberIds.reduce((a, m) => a + itemSub[m], 0);
  const shares = {};
  if (totalItemSub === 0) {
    memberIds.forEach((m) => (shares[m] = 0));
    return { shares, itemSub, extras: charges, unclaimed: receipt.items.filter((it) => !(it.claimedBy || []).length) };
  }
  memberIds.forEach((m) => {
    shares[m] = itemSub[m] + Math.floor((charges * itemSub[m]) / totalItemSub);
  });
  let left = charges - memberIds.reduce((a, m) => a + (shares[m] - itemSub[m]), 0);
  const rem = memberIds
    .map((m) => ({ m, r: (charges * itemSub[m]) % totalItemSub }))
    .sort((a, b) => b.r - a.r);
  for (let k = 0; k < left; k++) shares[rem[k % memberIds.length].m] += 1;
  return { shares, itemSub, extras: charges, unclaimed: receipt.items.filter((it) => !(it.claimedBy || []).length) };
}

export function receiptTotal(receipt) {
  return (
    (receipt.items || []).reduce((a, it) => a + it.qty * it.unitSen, 0)
    + (receipt.deliverySen || 0) + (receipt.packagingSen || 0) + (receipt.taxSen || 0)
    + (receipt.serviceSen || 0) + (receipt.roundingSen || 0) - (receipt.discountSen || 0)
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

// ---------- My Money: analytics (active house) ----------

// Totals for the logged-in user in one house. spent = my shares of posted
// receipts/bills; paid = what I paid out of pocket; owed = negative balance
// (I owe the house); receivable = positive balance (the house owes me).
export function myHouseTotals(group, userId) {
  const bal = balances(group);
  let spent = 0;
  let paid = 0;
  group.receipts.filter((r) => r.posted).forEach((r) => {
    spent += r.shares[userId] || 0;
    if (r.paidBy === userId) paid += receiptTotal(r);
  });
  group.bills.filter((b) => b.posted).forEach((b) => {
    spent += b.shares[userId] || 0;
    if (b.paidBy === userId) paid += b.totalSen;
  });
  const mine = bal[userId] || 0;
  return { spent, paid, iOwe: Math.max(0, -mine), owedToMe: Math.max(0, mine) };
}

// Every posted entry in a house as one spending record (a bill's category is
// its type; a receipt's is its category field, defaulting to 'others').
export function houseEntries(group) {
  const entries = [];
  group.bills.filter((b) => b.posted).forEach((b) => {
    entries.push({ id: b.id, kind: 'bill', category: b.type, date: b.date, totalSen: b.totalSen, shares: b.shares || {}, paidBy: b.paidBy, source: b });
  });
  group.receipts.filter((r) => r.posted).forEach((r) => {
    entries.push({ id: r.id, kind: 'receipt', category: r.category || 'others', date: r.date, totalSen: receiptTotal(r), shares: r.shares || {}, paidBy: r.paidBy, source: r });
  });
  return entries;
}

export function entryMySen(entry, userId) {
  return (entry.shares[userId] || 0);
}

// Bucket entries for the spending-over-time chart. 'week' = last 7 days by
// ISO date, 'month' = last 30 days, 'year' = last 12 calendar months.
export function bucketByTime(entries, userId, mode) {
  const now = new Date();
  const buckets = [];
  if (mode === 'year') {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: d.toLocaleString('en', { month: 'short' }), sen: 0 });
    }
  } else {
    const days = mode === 'week' ? 7 : 30;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      buckets.push({ key: iso, label: mode === 'week' ? iso.slice(5) : String(d.getDate()), sen: 0 });
    }
  }
  const byKey = {};
  buckets.forEach((b) => (byKey[b.key] = b));
  entries.forEach((e) => {
    if (!e.date) return;
    let key;
    if (mode === 'year') key = e.date.slice(0, 7);
    else if (e.date in byKey) key = e.date;
    else return; // outside the window
    if (!(key in byKey)) return;
    byKey[key].sen += entryMySen(e, userId);
  });
  return buckets;
}

// Sum my spending per category for the donut chart, with drill-down support.
export function sumByCategory(entries, userId) {
  const out = {};
  entries.forEach((e) => {
    out[e.category] = (out[e.category] || 0) + entryMySen(e, userId);
  });
  return out;
}

// Open settlement claims: the debtor says they paid, the creditor has not
// confirmed yet. Confirmed records never appear here — balances() has already
// applied them.
export function openSettlements(group) {
  return (group.settlements || []).filter((s) => s.paidByDebtor === true && s.confirmedByCreditor === false);
}

// Who owes whom (from the greedy settlement matching) with the two-step
// settlement flags folded in, for the money page's transfers card.
// A settlement record is a real-world payment. Once confirmed it is applied
// in balances() and its transfer disappears. An open record is a claim
// awaiting creditor confirmation: it only marks a transfer when it matches
// that transfer's from, to AND amountSen. If balances changed so no transfer
// matches the record, the claim is stale and simply not shown.
// confirmedByCreditor is false by construction — confirmed payments never
// appear as transfers.
export function houseTransfers(group) {
  const bal = balances(group);
  const transfers = computeSettlements(bal);
  const open = openSettlements(group);
  return transfers.map((t) => {
    const rec = open.find((s) => s.from === t.from && s.to === t.to && s.amountSen === t.amountSen);
    return {
      ...t,
      paidByDebtor: !!rec,
      confirmedByCreditor: false,
    };
  });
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
