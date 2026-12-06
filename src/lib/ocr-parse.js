// Pure parser: turns raw OCR text lines from a receipt image into structured
// data (merchant, date, items, charges, total). No I/O — fully unit-testable.
//
// Input shape (from the OCR sidecar /v1/ocr response):
//   { lines: [{ text, confidence }], confidence }
// A plain string is also accepted (split on newlines) for manual entry and tests.
//
// Malaysian receipt conventions handled:
//   SUBTOTAL/SUB TOTAL, SST/TAX, SERVICE CHARGE, DISC/DISCOUNT, RND/ROUNDING,
//   TOTAL/AMOUNT DUE/BALANCE DUE; RM amounts; "2 x 12.00" or "2x12.00" qty lines.

const CHARGE_KEYS = ['subtotal', 'tax', 'service', 'discount', 'rounding', 'total'];

function toSen(amountStr) {
  if (amountStr == null) return null;
  const n = parseFloat(String(amountStr).replace(/,/g, ''));
  if (isNaN(n)) return null;
  return Math.round(n * 100);
}

// Discount lines are usually printed as a subtraction ("DISCOUNT -1.00" or
// "DISCOUNT 1.00" meaning RM1.00 off). Keep the magnitude; the sign is
// applied by the consumers (computeMismatch, receiptTotal).
function magnitude(amount) {
  return amount == null ? null : Math.abs(amount);
}

function labelFor(text) {
  const t = text.toUpperCase().replace(/\s+/g, ' ').trim();
  if (/(TAX\s*INVOICE|INVOICE\s*NO|RECEIPT\s*NO)/.test(t)) return null; // header, not a charge
  if (/(SUB\s*TOTAL|SUBTOTAL)/.test(t) && !/TOTAL\s*ITEM/.test(t)) return 'subtotal';
  if (/(SST|SALES\s*TAX|GST|TAX\b)/.test(t)) return 'tax';
  if (/(SERVICE\s*(CHARGE|FEE)|SERVICE\s*\d+\s*%|SRV\s*CHG|SVC\s*CHG)/.test(t)) return 'service';
  if (/(DISC|DISCOUNT|VOUCHER|PROMO)/.test(t)) return 'discount';
  if (/(ROUND|RND|ADJ|OLERANCE)/.test(t)) return 'rounding';
  if (/(^|\s)(GRAND\s*)?TOTAL|AMOUNT\s*DUE|BALANCE\s*DUE|AMOUNT\s*PAYABLE/.test(t)) return 'total';
  return null;
}

// Receipt amounts sit at the end of the line; take the LAST number, not the first.
function amountInLine(text) {
  const matches = text.match(/-?\d+(?:[.,]\d{1,3})?/g);
  if (!matches) return null;
  return toSen(matches[matches.length - 1]);
}

function pickDate(text) {
  // 25/12/2026, 25-12-2026, 2026-12-25 (DD/MM/YYYY assumed for Malaysian receipts)
  const m = text.match(/(\d{2})[/.-](\d{2})[/.-](\d{4})/) || text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  if (m[0].length === 10 && m[1].length === 4) return `${m[1]}-${m[2]}-${m[3]}`;
  const [d, mo, y] = [m[1], m[2], m[3]].map((x) => parseInt(x, 10));
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Item line shapes, tried in order:
//   "2 x RM5.00 Ayam"   qty + unit price + name
//   "2 x Teh ais 3.00"  qty + name + line total (unit = total / qty)
//   "Nasi kandar 12.00" name + unit price
const QTY_PRICE_NAME = /^(\d+)\s*[xX×]\s*(?:RM)?\s*(\d+(?:[.,]\d{1,3}))\s+(.+)$/;
const QTY_NAME_PRICE = /^(\d+)\s*[xX×]\s+(.+?)\s+(?:RM)?(\d+(?:[.,]\d{1,3}))\s*$/;
const NAME_PRICE = /^(.+?)\s+(?:RM)?(\d+(?:[.,]\d{2,3}))\s*$/;

// Extract items: lines that aren't charge labels, dates, or headers, and that
// match one of the item-line shapes above.
function extractItems(lines) {
  const items = [];
  for (const text of lines) {
    const t = text.trim();
    if (!t) continue;
    if (labelFor(t)) continue;
    if (pickDate(t)) continue;
    if (/(RECEIPT|INVOICE|TAX\s*INVOICE|NO\.?\s*[:#]|THANK|CASH|CARD|CHANGE|CASHIER|TEL)/i.test(t)) continue;

    let m = t.match(QTY_PRICE_NAME);
    if (m) {
      const qty = parseInt(m[1], 10);
      const unitSen = toSen(m[2]);
      const name = m[3].replace(/RM/g, '').trim();
      if (qty >= 1 && unitSen > 0 && name) items.push({ name, qty, unitSen });
      continue;
    }
    m = t.match(QTY_NAME_PRICE);
    if (m) {
      const qty = parseInt(m[1], 10);
      const name = m[2].replace(/RM/g, '').trim();
      const lineSen = toSen(m[3]);
      if (qty >= 1 && lineSen > 0 && name) items.push({ name, qty, unitSen: Math.round(lineSen / qty) });
      continue;
    }
    m = t.match(NAME_PRICE);
    if (m) {
      const name = m[1].replace(/RM/g, '').trim();
      const unitSen = toSen(m[2]);
      if (name && unitSen > 0) items.push({ name, qty: 1, unitSen });
    }
  }
  return items;
}

export function parseReceipt(ocr) {
  return parseReceiptOfType(ocr, 'restaurant');
}

// Utility bills (TNB/eletrik, water, telecom, etc.): a provider name, one
// amount due, maybe a due date — no per-item lines. Parsed into a single-line
// "bill" shape the review screen understands.
export function parseUtilityBill(ocr) {
  const base = extractLinesAndConfidence(ocr);
  if (!base) return { unreadable: true, reason: 'No OCR text.' };
  const { lines, avgConfidence } = base;

  // Amount due: "Jumlah Perlu Dibayar RM 296.90", "JUMLAH TAGIHAN", "AMOUNT DUE",
  // "Amaun Tertunggak" — first match wins; later repeats are the same figure.
  const DUE_PATTERNS = /(JUMLAH\s*PERLU\s*DIBAYAR|JUMLAH\s*TAGIHAN|AMOUNT\s*DUE|AMAUN\s*TERTUNGGAK|JUMLAH\s*TERHUTANG|TUNGGA?KAN)/i;
  let totalSen = null;
  let merchant = '';
  for (const line of lines) {
    if (totalSen == null && DUE_PATTERNS.test(line)) {
      const amount = amountInLine(line);
      if (amount != null && amount > 0) { totalSen = amount; continue; }
    }
  }
  // Fallback: a standalone amount next to an "Amaun"/"Amaun (RM)" label, or the
  // largest plausible amount line (bills repeat the due figure several times,
  // and duplicates survive OCR noise better than one-off numbers).
  if (totalSen == null) {
    const amounts = [];
    for (const line of lines) {
      const m = line.match(/(?:RM)?\s*(\d{2,4}[.,]\d{2})\s*$/);
      if (m) amounts.push(toSen(m[1]));
    }
    if (amounts.length >= 2) {
      // Most-repeated amount, ties broken by largest.
      const counts = {};
      amounts.forEach((a) => (counts[a] = (counts[a] || 0) + 1));
      totalSen = Object.entries(counts).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    }
  }

  // Provider: first readable line that isn't numbers/labels — TNB bills lead
  // with "TENAGA NASIONAL BERHAD"; water: "PENGURUSAN ASET..." etc.
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.length < 4 || /\d/.test(t)) continue;
    if (/(BILL|INVOIS|CUKAI|NOTIS|INVOICE|STATEMENT|ELEKTRIK|DAN)/i.test(t) && t.length < 25) continue;
    merchant = t;
    break;
  }
  if (!merchant) {
    const tnb = lines.find((l) => /TENAGA|TNB|NASIONAL/i.test(l));
    if (tnb) merchant = tnb;
  }

  const date = (lines.map(pickDate).find(Boolean)) || null;

  if (totalSen == null) {
    return { unreadable: true, reason: 'No amount due could be read from this bill.' };
  }
  if (avgConfidence < 0.3) {
    return { unreadable: true, reason: 'The image may be too blurry — text confidence is low.' };
  }

  // Represent the bill as a single line item so the existing review/split flow
  // works unchanged: the whole bill is split among housemates.
  const bill = {
    merchant: merchant || 'Utility bill',
    date,
    items: [{ name: merchant ? merchant + ' bill' : 'Utility bill', qty: 1, unitSen: totalSen }],
    subtotalSen: totalSen,
    taxSen: null,
    serviceSen: null,
    discountSen: null,
    roundingSen: null,
    totalSen,
    confidence: avgConfidence,
    unreadable: false,
    type: 'utility',
  };
  return bill;
}

function extractLinesAndConfidence(ocr) {
  if (!ocr || (!ocr.lines && typeof ocr.text !== 'string' && typeof ocr !== 'string')) return null;
  let rawLines;
  if (Array.isArray(ocr.lines)) {
    rawLines = ocr.lines.map((l) => String(l.text || ''));
  } else {
    rawLines = String(ocr.text || ocr).split(/\r?\n/);
  }
  const confidences = Array.isArray(ocr.lines) && ocr.lines.length
    ? ocr.lines.map((l) => (typeof l.confidence === 'number' ? l.confidence : 1))
    : [typeof ocr.confidence === 'number' ? ocr.confidence : 1];
  return {
    lines: rawLines.map((s) => s.trim()),
    avgConfidence: confidences.reduce((a, b) => a + b, 0) / confidences.length,
  };
}

export function parseReceiptOfType(ocr) {
  const base = extractLinesAndConfidence(ocr);
  if (!base) return { unreadable: true, reason: 'No OCR text.' };
  const { lines, avgConfidence } = base;
  const charges = { subtotalSen: null, taxSen: null, serviceSen: null, discountSen: null, roundingSen: null, totalSen: null };

  for (const line of lines) {
    const key = labelFor(line);
    if (!key) continue;
    const amount = magnitude(amountInLine(line));
    if (amount == null) continue;
    if (key === 'subtotal' && charges.subtotalSen == null) charges.subtotalSen = amount;
    if (key === 'tax' && charges.taxSen == null) charges.taxSen = amount;
    if (key === 'service' && charges.serviceSen == null) charges.serviceSen = amount;
    if (key === 'discount' && charges.discountSen == null) charges.discountSen = amount;
    if (key === 'rounding' && charges.roundingSen == null) charges.roundingSen = amount;
    if (key === 'total' && charges.totalSen == null) charges.totalSen = amount;
  }

  const merchant = lines.find((l) => l && l.length > 2 && !labelFor(l) && !pickDate(l) && !amountInLine(l)
    && !/(RECEIPT|INVOICE|NO\.?\s*[:#]|THANK|CASH|CARD|CHANGE|CASHIER|TEL)/i.test(l)) || '';
  const date = (lines.map(pickDate).find(Boolean)) || null;

  const items = extractItems(lines);

  // A receipt is unusable if it has no items and no total — offer retry/manual.
  if (items.length === 0 && charges.totalSen == null) {
    return { unreadable: true, reason: 'No item lines or total could be read from this image.' };
  }
  if (avgConfidence < 0.4) {
    return { unreadable: true, reason: 'The image may be too blurry — text confidence is low.' };
  }

  return {
    merchant,
    date,
    items,
    ...charges,
    confidence: avgConfidence,
    unreadable: false,
  };
}

// Does the parsed data add up? Returns the mismatch in sen (0 = consistent).
// total = items + tax + service + rounding − discount (delivery/packaging are
// entered by the user for food orders, not typically printed on receipts).
export function computeMismatch(parsed) {
  const itemsSen = parsed.items.reduce((a, it) => a + it.qty * it.unitSen, 0);
  const expected = itemsSen
    + (parsed.taxSen || 0) + (parsed.serviceSen || 0) + (parsed.roundingSen || 0)
    - (parsed.discountSen || 0);
  const total = parsed.totalSen != null ? parsed.totalSen : expected;
  return { itemsSen, expectedSen: expected, totalSen: total, mismatchSen: total - expected };
}

export const CHARGE_LABELS = CHARGE_KEYS;
