// Server-only OCR proxy: the browser uploads a receipt image here, this route
// forwards it to the PaddleOCR sidecar (docker-compose.yml) and returns parsed
// receipt data. The sidecar URL and secret live in server env vars only.
import { NextResponse } from 'next/server';
import { parseReceipt, parseUtilityBill, computeMismatch } from '../../../lib/ocr-parse.js';
import { verifyFirebaseIdToken } from '../../../lib/token-verify.js';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB, same as the sidecar default

export async function POST(request) {
  const serviceUrl = process.env.OCR_SERVICE_URL;
  const secret = process.env.OCR_SECRET_KEY;
  if (!serviceUrl) {
    return NextResponse.json({ error: 'OCR service is not configured (OCR_SERVICE_URL).' }, { status: 503 });
  }

  // Auth gate: the OCR sidecar is expensive, so only signed-in users may call it.
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return NextResponse.json({ error: 'Please sign in to scan receipts.' }, { status: 401 });
  }
  try {
    await verifyFirebaseIdToken(token);
  } catch {
    return NextResponse.json({ error: 'Please sign in to scan receipts.' }, { status: 401 });
  }

  let body;
  try {
    body = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected a multipart form upload.' }, { status: 400 });
  }
  const file = body.get('file');
  if (!file || typeof file === 'string') {
    return NextResponse.json({ error: 'No receipt image received.' }, { status: 400 });
  }
  // Optional: the client tells us what kind of document this is, because a
  // utility bill and a restaurant receipt need completely different parsing.
  const docType = body.get('type') === 'utility' ? 'utility' : 'restaurant';
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'Image is larger than 10 MB.' }, { status: 413 });
  }
  if (file.type && !file.type.startsWith('image/')) {
    return NextResponse.json({ error: 'Only image files are supported.' }, { status: 415 });
  }

  let ocrRes;
  try {
    // The sidecar (GHCR image) accepts JSON { source: data-URI } or multipart.
    // Passing the File object directly makes fetch stream raw bytes with an
    // image/png Content-Type, which the sidecar rejects ("Invalid JSON body"),
    // so re-send the upload as multipart/form-data with a 'file' field.
    const form = new FormData();
    form.append('file', file, file.name || 'receipt');
    ocrRes = await fetch(serviceUrl.replace(/\/$/, '') + '/v1/ocr', {
      method: 'POST',
      headers: secret ? { Authorization: 'Bearer ' + secret } : {},
      body: form,
      signal: AbortSignal.timeout(120_000), // OCR on CPU can be slow; don't cut it off mid-scan
    });
  } catch (e) {
    const timedOut = e?.name === 'TimeoutError';
    return NextResponse.json(
      { error: timedOut ? 'OCR took too long (over 2 minutes). Try a smaller or clearer image.' : 'Could not reach the OCR service. Is it running? (see scripts/ocr-sidecar)' },
      { status: 502 },
    );
  }

  if (!ocrRes.ok) {
    let detail = '';
    try {
      const j = await ocrRes.json();
      detail = j.detail || j.error || '';
    } catch { /* body wasn't JSON */ }
    return NextResponse.json(
      { error: 'The OCR service rejected the image' + (detail ? ': ' + detail : '.') },
      { status: 502 },
    );
  }

  let ocrJson;
  try {
    ocrJson = await ocrRes.json();
  } catch {
    return NextResponse.json({ error: 'The OCR service returned an unreadable response.' }, { status: 502 });
  }

  // sidecar envelope: { status, data: { text, lines, confidence } }
  const data = ocrJson.data || ocrJson;
  // The GHCR sidecar returns lines as an array of per-line groups:
  // [[{ text, box, confidence }], ...] — the local python sidecar and the
  // parser both expect a flat [{ text, confidence }, ...]. Flatten groups.
  const rawLines = Array.isArray(data.lines)
    ? data.lines.flatMap((group) => (Array.isArray(group) ? group : [group]))
    : data.lines;
  const raw = { lines: rawLines, text: data.text, confidence: data.confidence };
  const parsed = docType === 'utility' ? parseUtilityBill(raw) : parseReceipt(raw);
  const mismatch = parsed.unreadable ? null : computeMismatch(parsed);
  return NextResponse.json({ parsed, mismatch });
}
