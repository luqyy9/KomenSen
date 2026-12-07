// Server-only OCR proxy: the browser uploads a receipt image here, this route
// forwards it to the PaddleOCR sidecar (docker-compose.yml) and returns parsed
// receipt data. The sidecar URL and secret live in server env vars only.
import { NextResponse } from 'next/server';
import { parseReceipt, computeMismatch } from '../../../lib/ocr-parse.js';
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
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'Image is larger than 10 MB.' }, { status: 413 });
  }
  if (file.type && !file.type.startsWith('image/')) {
    return NextResponse.json({ error: 'Only image files are supported.' }, { status: 415 });
  }

  let ocrRes;
  try {
    ocrRes = await fetch(serviceUrl.replace(/\/$/, '') + '/v1/ocr', {
      method: 'POST',
      headers: secret ? { Authorization: 'Bearer ' + secret } : {},
      body: file,
    });
  } catch {
    return NextResponse.json({ error: 'Could not reach the OCR service. Is it running? (docker compose up -d)' }, { status: 502 });
  }

  if (!ocrRes.ok) {
    return NextResponse.json({ error: 'The OCR service rejected the image.' }, { status: 502 });
  }

  let ocrJson;
  try {
    ocrJson = await ocrRes.json();
  } catch {
    return NextResponse.json({ error: 'The OCR service returned an unreadable response.' }, { status: 502 });
  }

  // sidecar envelope: { status, data: { text, lines, confidence } }
  const data = ocrJson.data || ocrJson;
  const parsed = parseReceipt({ lines: data.lines, text: data.text, confidence: data.confidence });
  const mismatch = parsed.unreadable ? null : computeMismatch(parsed);
  return NextResponse.json({ parsed, mismatch });
}
