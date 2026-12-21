import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { createAccessVerifier, type AccessJwk, type AccessVerifier } from '../auth/access';

export const TEAM = 'team.cloudflareaccess.com';
export const AUDIENCE = 'a'.repeat(64);
/** The moment every test token is signed at, in seconds. */
export const NOW = 1_800_000_000;

const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

export type Signer = { kid: string; jwk: AccessJwk; privateKey: KeyObject };

export function newSigner(kid: string): Signer {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, jwk: { ...(publicKey.export({ format: 'jwk' }) as AccessJwk), kid, alg: 'RS256' }, privateKey };
}

export type Claims = Record<string, unknown>;

/** A token as Cloudflare Access signs one; `claims` and `header` replace the defaults. */
export function accessToken(signer: Signer, email: string, claims: Claims = {}, header: Claims = {}): string {
  const head = b64({ alg: 'RS256', kid: signer.kid, typ: 'JWT', ...header });
  const body = b64({ aud: [AUDIENCE], iss: `https://${TEAM}`, email, type: 'app', iat: NOW - 60, nbf: NOW - 60, exp: NOW + 3600, ...claims });
  const signature = createSign('RSA-SHA256').update(`${head}.${body}`).sign(signer.privateKey).toString('base64url');
  return `${head}.${body}.${signature}`;
}

/** A verifier that knows `signers`' keys and reads the clock as NOW. */
export function testVerifier(...signers: Signer[]): AccessVerifier {
  return createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys: async () => signers.map((s) => s.jwk), now: () => NOW * 1000 });
}
