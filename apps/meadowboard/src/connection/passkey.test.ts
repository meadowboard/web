import { describe, expect, it, vi } from 'vite-plus/test';
import {
  assertionToJSON,
  fromBase64Url,
  listOidcProviders,
  oidcErrorFrom,
  oidcStartUrl,
  parseRequestOptions,
  safeReturnPath,
  signInAgainUrl,
  signInWithPasskey,
  toBase64Url,
} from './passkey.ts';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const ME = { actor: { id: 'a1', kind: 'human' }, scopes: [], role: 'member' };

it('converts base64url both ways, without padding', () => {
  expect(toBase64Url(bytes(251, 255, 0))).toBe('-_8A');
  expect(new Uint8Array(fromBase64Url('-_8A'))).toEqual(new Uint8Array([251, 255, 0]));
  expect(new Uint8Array(fromBase64Url('AQ'))).toEqual(new Uint8Array([1]));
});

it('turns request options JSON into the binary form', () => {
  const options = parseRequestOptions({
    challenge: 'AQID',
    rpId: 'acme.test',
    userVerification: 'required',
    allowCredentials: [],
  });
  expect(new Uint8Array(options.challenge as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
  expect(options).toMatchObject({ rpId: 'acme.test', userVerification: 'required' });
});

const fakeCredential = {
  id: 'cred',
  rawId: bytes(1),
  type: 'public-key',
  authenticatorAttachment: 'platform',
  getClientExtensionResults: () => ({}),
  response: {
    clientDataJSON: bytes(2),
    authenticatorData: bytes(3),
    signature: bytes(4),
    userHandle: bytes(5),
  },
} as unknown as PublicKeyCredential;

it('serialises an assertion as AuthenticationResponseJSON', () => {
  expect(assertionToJSON(fakeCredential)).toEqual({
    id: 'cred',
    rawId: 'AQ',
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: { clientDataJSON: 'Ag', authenticatorData: 'Aw', signature: 'BA', userHandle: 'BQ' },
  });
});

describe('signInWithPasskey', () => {
  const server = (verifyStatus = 200) => {
    const bodies: unknown[] = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.body) bodies.push(JSON.parse(init.body as string));
      return url.endsWith('/options')
        ? json(200, { challenge_id: 'c1', options: { challenge: 'AQID', allowCredentials: [] } })
        : verifyStatus === 200
          ? json(200, ME)
          : json(verifyStatus, { reason_key: 'auth.passkey_invalid' });
    }) as unknown as typeof fetch;
    return { fetchFn, bodies };
  };

  it('signs in with the passkey the browser returns', async () => {
    const { fetchFn, bodies } = server();
    const get = vi.fn(async () => fakeCredential);
    expect(await signInWithPasskey(fetchFn, { get })).toEqual({ kind: 'signed-in', me: ME });
    expect(bodies[0]).toMatchObject({ challenge_id: 'c1', credential: { id: 'cred' } });
  });

  it('treats a closed prompt as cancelled, not as an error', async () => {
    const { fetchFn } = server();
    const get = async () => {
      throw new DOMException('Cancelled', 'NotAllowedError');
    };
    expect(await signInWithPasskey(fetchFn, { get })).toEqual({ kind: 'cancelled' });
  });

  it('reports a passkey the server refuses, rate limits and an unreachable server', async () => {
    const get = async () => fakeCredential;
    expect(await signInWithPasskey(server(400).fetchFn, { get })).toEqual({
      kind: 'error',
      error: 'passkeyInvalid',
    });
    expect(await signInWithPasskey(server(429).fetchFn, { get })).toEqual({
      kind: 'error',
      error: 'rateLimited',
    });
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await signInWithPasskey(down, { get })).toEqual({ kind: 'error', error: 'unreachable' });
  });
});

describe('OIDC', () => {
  it('lists providers, and none when the list is unavailable', async () => {
    const providers = [{ id: 'p1', name: 'Keycloak' }];
    expect(await listOidcProviders((async () => json(200, { providers })) as typeof fetch)).toEqual(
      providers,
    );
    expect(await listOidcProviders((async () => json(500)) as typeof fetch)).toEqual([]);
  });

  it('starts at the server with a same-host return path', () => {
    const provider = { id: 'p1', name: 'Keycloak' };
    expect(oidcStartUrl(provider, '/projects/WEB')).toBe(
      '/v1/auth/oidc/p1/start?return_to=%2Fprojects%2FWEB',
    );
    expect(oidcStartUrl(provider, '//evil.test/x')).toBe('/v1/auth/oidc/p1/start?return_to=%2F');
  });

  it('reads the reason the server sent back', () => {
    expect(oidcErrorFrom('')).toBeUndefined();
    expect(oidcErrorFrom('?error=auth.oidc_not_invited')).toBe('oidcNotInvited');
    expect(oidcErrorFrom('?error=auth.oidc_account_exists')).toBe('oidcAccountExists');
    expect(oidcErrorFrom('?error=auth.oidc_failed')).toBe('oidcFailed');
    expect(oidcErrorFrom('?error=something.else')).toBe('oidcFailed');
  });
});

describe('safeReturnPath', () => {
  it('keeps same-site paths and replaces anything else with the start page', () => {
    expect(safeReturnPath('/preferences')).toBe('/preferences');
    expect(safeReturnPath('//evil.example')).toBe('/');
    expect(safeReturnPath('/\\evil.example')).toBe('/');
    expect(safeReturnPath('https://evil.example')).toBe('/');
    expect(safeReturnPath(null)).toBe('/');
    expect(signInAgainUrl('/preferences')).toBe('/sign-in/again?return_to=%2Fpreferences');
  });
});
