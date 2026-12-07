// @vitest-environment node
// POST /api/ocr must reject unauthenticated requests before touching the
// OCR sidecar. token-verify and ocr-parse are mocked: the sidecar forwarding
// path is deliberately not tested here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route.js';
import { verifyFirebaseIdToken } from '../../../lib/token-verify.js';

vi.mock('../../../lib/token-verify.js', () => ({ verifyFirebaseIdToken: vi.fn() }));
vi.mock('../../../lib/ocr-parse.js', () => ({ parseReceipt: vi.fn(), computeMismatch: vi.fn() }));

const request = (headers) => new Request('http://localhost/api/ocr', { method: 'POST', headers });

describe('POST /api/ocr authentication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.OCR_SERVICE_URL = 'http://localhost:8090';
  });

  it('returns 401 when the Authorization header is missing', async () => {
    const res = await POST(request({}));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'Please sign in to scan receipts.' });
    expect(verifyFirebaseIdToken).not.toHaveBeenCalled();
  });

  it('returns 401 when the Firebase ID token fails verification', async () => {
    verifyFirebaseIdToken.mockRejectedValueOnce(new Error('invalid token'));
    const res = await POST(request({ Authorization: 'Bearer x' }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'Please sign in to scan receipts.' });
    expect(verifyFirebaseIdToken).toHaveBeenCalledWith('x');
  });
});
