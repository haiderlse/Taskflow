import { describe, it, expect, vi } from 'vitest';
import { createAccessVerifier, accessConfig, type AccessJwk } from '../auth/access';
import { AUDIENCE, NOW, TEAM, accessToken, newSigner, testVerifier } from './accessHelper';

const signer = newSigner('key-1');
const stranger = newSigner('key-1');
const verify = testVerifier(signer);

describe('a Cloudflare Access token', () => {
  it('gives the address it was signed for, in lower case', async () => {
    expect(await verify(accessToken(signer, 'Owner@Example.com'))).toBe('owner@example.com');
  });

  it('is refused when someone else signed it, even under the same key name', async () => {
    expect(await verify(accessToken(stranger, 'owner@example.com'))).toBeNull();
  });

  it('is refused when its contents were changed after signing', async () => {
    const [head, , signature] = accessToken(signer, 'someone@example.com').split('.');
    const [, body] = accessToken(stranger, 'owner@example.com').split('.');
    expect(await verify(`${head}.${body}.${signature}`)).toBeNull();
  });

  it.each([
    ['for another application', { aud: ['b'.repeat(64)] }],
    ['with no audience', { aud: undefined }],
    ['from another team', { iss: 'https://other.cloudflareaccess.com' }],
    ['that has expired', { exp: NOW - 1 }],
    ['with no expiry', { exp: undefined }],
    ['that is not valid yet', { nbf: NOW + 600 }],
    ['with no address', { email: undefined }],
    ['with an address that is not text', { email: ['owner@example.com'] }],
  ])('is refused %s', async (_name, claims) => {
    expect(await verify(accessToken(signer, 'owner@example.com', claims))).toBeNull();
  });

  it('takes an audience given as one string', async () => {
    expect(await verify(accessToken(signer, 'owner@example.com', { aud: AUDIENCE }))).toBe('owner@example.com');
  });

  it.each([
    ['unsigned', { alg: 'none' }],
    ['signed with a shared secret', { alg: 'HS256' }],
    ['with no key name', { kid: undefined }],
    ['under a key name nobody published', { kid: 'key-9' }],
  ])('is refused %s', async (_name, header) => {
    expect(await verify(accessToken(signer, 'owner@example.com', {}, header))).toBeNull();
  });

  it.each([
    ['empty', ''],
    ['one part', 'not-a-token'],
    ['two parts', 'a.b'],
    ['three parts that are not a token', 'a.b.c'],
    ['four parts', 'a.b.c.d'],
    ['far too long', `${'x'.repeat(9000)}.y.z`],
  ])('is refused when malformed: %s', async (_name, token) => {
    expect(await verify(token)).toBeNull();
  });

  it('is refused, without throwing, when the keys cannot be fetched', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing = createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys: async () => { throw new Error('offline'); }, now: () => NOW * 1000 });
    expect(await failing(accessToken(signer, 'owner@example.com'))).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('the team’s signing keys', () => {
  it('are fetched once from the team’s own address and then remembered', async () => {
    const fetchKeys = vi.fn(async (_url: string): Promise<AccessJwk[]> => [signer.jwk]);
    const cached = createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys, now: () => NOW * 1000 });
    await cached(accessToken(signer, 'owner@example.com'));
    await cached(accessToken(signer, 'owner@example.com'));
    expect(fetchKeys).toHaveBeenCalledTimes(1);
    expect(fetchKeys).toHaveBeenCalledWith(`https://${TEAM}/cdn-cgi/access/certs`);
  });

  it('are fetched again for a new key name, at most once a minute', async () => {
    const next = newSigner('key-2');
    let published = [signer.jwk];
    let clock = NOW * 1000;
    const fetchKeys = vi.fn(async (): Promise<AccessJwk[]> => published);
    const rotating = createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys, now: () => clock });
    expect(await rotating(accessToken(signer, 'owner@example.com'))).toBe('owner@example.com');
    expect(await rotating(accessToken(next, 'owner@example.com'))).toBeNull();
    expect(await rotating(accessToken(next, 'owner@example.com'))).toBeNull();
    expect(fetchKeys).toHaveBeenCalledTimes(1);
    published = [next.jwk];
    clock += 61_000;
    expect(await rotating(accessToken(next, 'owner@example.com'))).toBe('owner@example.com');
    expect(fetchKeys).toHaveBeenCalledTimes(2);
    // The key that was withdrawn no longer signs anything.
    expect(await rotating(accessToken(signer, 'owner@example.com'))).toBeNull();
  });

  it('are fetched once when several requests arrive together', async () => {
    const fetchKeys = vi.fn(async (): Promise<AccessJwk[]> => [signer.jwk]);
    const shared = createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys, now: () => NOW * 1000 });
    const token = accessToken(signer, 'owner@example.com');
    expect(await Promise.all([shared(token), shared(token), shared(token)])).toEqual(Array(3).fill('owner@example.com'));
    expect(fetchKeys).toHaveBeenCalledTimes(1);
  });

  it('are fetched again after an hour, so a withdrawn key stops working', async () => {
    let published = [signer.jwk];
    let clock = NOW * 1000;
    const hourly = createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys: async () => published, now: () => clock });
    const longLived = accessToken(signer, 'owner@example.com', { exp: NOW + 400_000 });
    expect(await hourly(longLived)).toBe('owner@example.com');
    published = [];
    clock += 61 * 60 * 1000;
    expect(await hourly(longLived)).toBeNull();
  });

  it('are kept through a short outage of the key list, and dropped after a day of it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let down = false;
    let clock = NOW * 1000;
    const fetchKeys = vi.fn(async (): Promise<AccessJwk[]> => {
      if (down) throw new Error('offline');
      return [signer.jwk];
    });
    const verifier = createAccessVerifier({ teamDomain: TEAM, audience: AUDIENCE }, { fetchKeys, now: () => clock });
    const longLived = accessToken(signer, 'owner@example.com', { exp: NOW + 400_000 });
    expect(await verifier(longLived)).toBe('owner@example.com');
    down = true;
    clock += 2 * 3600 * 1000;
    expect(await verifier(longLived)).toBe('owner@example.com');
    expect(fetchKeys).toHaveBeenCalledTimes(2);
    clock += 23 * 3600 * 1000;
    expect(await verifier(longLived)).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('accessConfig', () => {
  it('is off unless both values are set, and refuses half a configuration', () => {
    expect(accessConfig({})).toBeUndefined();
    expect(accessConfig({ TASKFLOW_ACCESS_TEAM_DOMAIN: '', TASKFLOW_ACCESS_AUD: '' })).toBeUndefined();
    expect(() => accessConfig({ TASKFLOW_ACCESS_TEAM_DOMAIN: TEAM })).toThrow('TASKFLOW_ACCESS_AUD');
    expect(() => accessConfig({ TASKFLOW_ACCESS_AUD: AUDIENCE })).toThrow('TASKFLOW_ACCESS_TEAM_DOMAIN');
  });

  it('takes the team domain with or without https://, and only a Cloudflare Access one', () => {
    expect(accessConfig({ TASKFLOW_ACCESS_TEAM_DOMAIN: ` https://Team.cloudflareaccess.com/ `, TASKFLOW_ACCESS_AUD: AUDIENCE })).toEqual({ teamDomain: TEAM, audience: AUDIENCE });
    expect(accessConfig({ TASKFLOW_ACCESS_TEAM_DOMAIN: TEAM, TASKFLOW_ACCESS_AUD: AUDIENCE })).toEqual({ teamDomain: TEAM, audience: AUDIENCE });
    for (const bad of ['example.com', 'team.cloudflareaccess.com.evil.example', 'team.cloudflareaccess.com/path', 'http://team.cloudflareaccess.com']) {
      expect(() => accessConfig({ TASKFLOW_ACCESS_TEAM_DOMAIN: bad, TASKFLOW_ACCESS_AUD: AUDIENCE })).toThrow('TASKFLOW_ACCESS_TEAM_DOMAIN');
    }
    expect(() => accessConfig({ TASKFLOW_ACCESS_TEAM_DOMAIN: TEAM, TASKFLOW_ACCESS_AUD: 'not hex' })).toThrow('TASKFLOW_ACCESS_AUD');
  });
});
