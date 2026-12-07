// Verifies Firebase ID tokens against Google's public JWKS (or an injected
// key set in tests) using jose.
import { beforeAll, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { verifyFirebaseIdToken } from './token-verify.js';

function makeToken(privateKey, { expires = '1h', audience = 'selfduit', issuer = 'https://securetoken.google.com/selfduit' } = {}) {
  return new SignJWT({ sub: 'uid-1' })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt()
    .setExpirationTime(expires)
    .setIssuer(issuer)
    .setAudience(audience)
    .sign(privateKey);
}

describe('verifyFirebaseIdToken', () => {
  let privateKey;
  let publicJwk;

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    publicJwk = await exportJWK(pair.publicKey);
  });

  const jwks = () => ({ keys: [publicJwk] });

  it('resolves with the payload for a valid selfduit token', async () => {
    const token = await makeToken(privateKey);
    const payload = await verifyFirebaseIdToken(token, { jwks: jwks() });
    expect(payload.sub).toBe('uid-1');
  });

  it('rejects an expired token', async () => {
    const token = await makeToken(privateKey, { expires: '-1h' });
    await expect(verifyFirebaseIdToken(token, { jwks: jwks() })).rejects.toThrow();
  });

  it('rejects a token issued for another Firebase project', async () => {
    const token = await makeToken(privateKey, { audience: 'other-project' });
    await expect(verifyFirebaseIdToken(token, { jwks: jwks() })).rejects.toThrow();
  });
});
