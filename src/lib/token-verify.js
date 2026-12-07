// Server-only Firebase ID token verification via jose.
//
// The /api/ocr route uses this to prove the caller is signed in before
// spending PaddleOCR sidecar compute. Tokens are verified against Google's
// public JWKS; issuer/audience must match our Firebase project ('selfduit').
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

// Created lazily so importing this module never triggers network I/O.
let remoteKeyStore;

export async function verifyFirebaseIdToken(token, { projectId = 'selfduit', jwks } = {}) {
  const keyStore = jwks
    ? createLocalJWKSet(jwks)
    : (remoteKeyStore ||= createRemoteJWKSet(new URL(FIREBASE_JWKS_URL)));
  const { payload } = await jwtVerify(token, keyStore, {
    issuer: 'https://securetoken.google.com/' + projectId,
    audience: projectId,
    algorithms: ['RS256'],
  });
  return payload;
}
