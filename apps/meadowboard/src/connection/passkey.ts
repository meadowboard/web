import { API_BASE, type Me } from './server.ts';

/** base64url without padding, as WebAuthn's JSON forms use it. */
export function fromBase64Url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function toBase64Url(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes =
    buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer)
      : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface RequestOptionsJSON {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: { id: string; type: string; transports?: string[] }[];
  userVerification?: UserVerificationRequirement;
}

/** `PublicKeyCredentialRequestOptionsJSON` to the binary form `navigator.credentials.get` takes. */
export function parseRequestOptions(json: RequestOptionsJSON): PublicKeyCredentialRequestOptions {
  return {
    challenge: fromBase64Url(json.challenge),
    timeout: json.timeout,
    rpId: json.rpId,
    userVerification: json.userVerification,
    allowCredentials: (json.allowCredentials ?? []).map((credential) => ({
      id: fromBase64Url(credential.id),
      type: 'public-key',
      transports: credential.transports as AuthenticatorTransport[] | undefined,
    })),
  };
}

/** The assertion as `AuthenticationResponseJSON` (WebAuthn Level 3). */
export function assertionToJSON(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
      authenticatorData: toBase64Url(response.authenticatorData),
      signature: toBase64Url(response.signature),
      userHandle: response.userHandle ? toBase64Url(response.userHandle) : undefined,
    },
  };
}

/** Whether this browser can sign in with a passkey at all. */
export function passkeysSupported(): boolean {
  return (
    typeof window !== 'undefined' && 'PublicKeyCredential' in window && !!navigator.credentials
  );
}

export type PasskeyOutcome =
  | { kind: 'signed-in'; me: Me }
  /** The person closed the browser's passkey prompt; nothing to report. */
  | { kind: 'cancelled' }
  | { kind: 'error'; error: 'passkeyInvalid' | 'rateLimited' | 'unreachable' };

/**
 * Signs in with a discoverable passkey (`specs/auth.md`, Passkeys): gets a challenge, lets the
 * browser ask for a passkey, and sends the assertion back. No email address is needed.
 */
export async function signInWithPasskey(
  fetchFn: typeof fetch = fetch,
  credentials: Pick<CredentialsContainer, 'get'> = navigator.credentials,
): Promise<PasskeyOutcome> {
  const post = (path: string, body?: object) =>
    fetchFn(`${API_BASE}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  let challenge: { challenge_id: string; options: RequestOptionsJSON };
  try {
    const response = await post('/auth/passkey/options');
    if (response.status === 429) return { kind: 'error', error: 'rateLimited' };
    if (!response.ok) return { kind: 'error', error: 'unreachable' };
    challenge = (await response.json()) as typeof challenge;
  } catch {
    return { kind: 'error', error: 'unreachable' };
  }
  let credential: PublicKeyCredential | null;
  try {
    credential = (await credentials.get({
      publicKey: parseRequestOptions(challenge.options),
    })) as PublicKeyCredential | null;
  } catch (error) {
    // NotAllowedError covers both "cancelled" and "timed out": neither is worth an error.
    if ((error as DOMException | undefined)?.name === 'NotAllowedError')
      return { kind: 'cancelled' };
    return { kind: 'error', error: 'passkeyInvalid' };
  }
  if (!credential) return { kind: 'cancelled' };
  try {
    const response = await post('/auth/passkey/verify', {
      challenge_id: challenge.challenge_id,
      credential: assertionToJSON(credential),
    });
    if (response.ok) return { kind: 'signed-in', me: (await response.json()) as Me };
    if (response.status === 429) return { kind: 'error', error: 'rateLimited' };
    if (response.status === 400) return { kind: 'error', error: 'passkeyInvalid' };
    return { kind: 'error', error: 'unreachable' };
  } catch {
    return { kind: 'error', error: 'unreachable' };
  }
}

export interface OidcProvider {
  id: string;
  name: string;
}

/** The OIDC providers that can sign in to this workspace, or none when the list can't be read. */
export async function listOidcProviders(fetchFn: typeof fetch = fetch): Promise<OidcProvider[]> {
  try {
    const response = await fetchFn(`${API_BASE}/auth/oidc/providers`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return [];
    return ((await response.json()) as { providers: OidcProvider[] }).providers;
  } catch {
    return [];
  }
}

/** Where a provider's button goes: the server redirects on to the provider. */
export function oidcStartUrl(provider: OidcProvider, returnTo: string): string {
  const path = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
  return `${API_BASE}/auth/oidc/${encodeURIComponent(provider.id)}/start?${new URLSearchParams({
    return_to: path,
  })}`;
}

/**
 * The reason the server sent back to `/sign-in?error=…` after an OIDC sign-in, as a locale key
 * under `signIn.error`, or undefined when there is none.
 */
export function oidcErrorFrom(search: string): string | undefined {
  const reason = new URLSearchParams(search).get('error');
  if (!reason) return undefined;
  switch (reason) {
    case 'auth.oidc_account_exists':
      return 'oidcAccountExists';
    case 'auth.oidc_not_invited':
      return 'oidcNotInvited';
    default:
      return 'oidcFailed';
  }
}

interface CreationOptionsJSON {
  rp: { id?: string; name: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  timeout?: number;
  excludeCredentials?: { id: string; type: string; transports?: string[] }[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

/**
 * `PublicKeyCredentialCreationOptionsJSON` to the binary form `navigator.credentials.create`
 * takes.
 */
export function parseCreationOptions(
  json: CreationOptionsJSON,
): PublicKeyCredentialCreationOptions {
  return {
    rp: json.rp,
    user: { ...json.user, id: fromBase64Url(json.user.id) },
    challenge: fromBase64Url(json.challenge),
    pubKeyCredParams: json.pubKeyCredParams,
    timeout: json.timeout,
    authenticatorSelection: json.authenticatorSelection,
    attestation: json.attestation,
    excludeCredentials: (json.excludeCredentials ?? []).map((credential) => ({
      id: fromBase64Url(credential.id),
      type: 'public-key',
      transports: credential.transports as AuthenticatorTransport[] | undefined,
    })),
  };
}

/** The new credential as `RegistrationResponseJSON` (WebAuthn Level 3). */
export function attestationToJSON(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
      attestationObject: toBase64Url(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    },
  };
}

/** One of the person's passkeys (the `Passkey` schema). */
export interface Passkey {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export type PasskeyChange<T> =
  | { kind: 'done'; value: T }
  /** The person closed the browser's passkey prompt; nothing to report. */
  | { kind: 'cancelled' }
  /** The session signed in too long ago for this; the person must sign in again first. */
  | { kind: 'reauthenticate' }
  /** `lastCredential`: it is the account's last way to sign in besides email codes. */
  | { kind: 'error'; error: 'passkeyInvalid' | 'rateLimited' | 'unreachable' | 'lastCredential' };

async function reasonOf(response: Response): Promise<string | undefined> {
  try {
    return ((await response.json()) as { reason_key?: string }).reason_key;
  } catch {
    return undefined;
  }
}

/** Maps a refusal of a passkey change to its outcome. */
async function refusal<T>(response: Response): Promise<PasskeyChange<T>> {
  if (response.status === 429) return { kind: 'error', error: 'rateLimited' };
  const reason = await reasonOf(response);
  if (reason === 'auth.reauthentication_required') return { kind: 'reauthenticate' };
  if (reason === 'auth.last_credential') return { kind: 'error', error: 'lastCredential' };
  if (response.status === 400) return { kind: 'error', error: 'passkeyInvalid' };
  return { kind: 'error', error: 'unreachable' };
}

/** The person's passkeys, oldest first, or `undefined` when they can't be read. */
export async function listPasskeys(fetchFn: typeof fetch = fetch): Promise<Passkey[] | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/me/passkeys`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return undefined;
    return ((await response.json()) as { passkeys: Passkey[] }).passkeys;
  } catch {
    return undefined;
  }
}

/**
 * Registers a new passkey named `name` (`specs/auth.md`, Passkeys): gets creation options, lets
 * the browser create the passkey, and sends it to the server.
 */
export async function addPasskey(
  name: string,
  fetchFn: typeof fetch = fetch,
  credentials: Pick<CredentialsContainer, 'create'> = navigator.credentials,
): Promise<PasskeyChange<Passkey>> {
  const post = (path: string, body?: object) =>
    fetchFn(`${API_BASE}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  let challenge: { challenge_id: string; options: CreationOptionsJSON };
  try {
    const response = await post('/me/passkeys/options');
    if (!response.ok) return await refusal(response);
    challenge = (await response.json()) as typeof challenge;
  } catch {
    return { kind: 'error', error: 'unreachable' };
  }
  let credential: PublicKeyCredential | null;
  try {
    credential = (await credentials.create({
      publicKey: parseCreationOptions(challenge.options),
    })) as PublicKeyCredential | null;
  } catch (error) {
    // Cancelled or timed out; InvalidStateError means this device already holds one of them.
    if ((error as DOMException | undefined)?.name === 'NotAllowedError')
      return { kind: 'cancelled' };
    return { kind: 'error', error: 'passkeyInvalid' };
  }
  if (!credential) return { kind: 'cancelled' };
  try {
    const response = await post('/me/passkeys', {
      challenge_id: challenge.challenge_id,
      credential: attestationToJSON(credential),
      name,
    });
    if (!response.ok) return await refusal(response);
    return { kind: 'done', value: (await response.json()) as Passkey };
  } catch {
    return { kind: 'error', error: 'unreachable' };
  }
}

/** Removes one of the person's passkeys. One that is already gone counts as removed. */
export async function removePasskey(
  id: string,
  fetchFn: typeof fetch = fetch,
): Promise<PasskeyChange<undefined>> {
  try {
    const response = await fetchFn(`${API_BASE}/me/passkeys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (response.ok || response.status === 404) return { kind: 'done', value: undefined };
    return await refusal(response);
  } catch {
    return { kind: 'error', error: 'unreachable' };
  }
}

/** The page that confirms who the person is before a sensitive change, then returns. */
export function signInAgainUrl(returnTo: string): string {
  return `/sign-in/again?${new URLSearchParams({ return_to: returnTo })}`;
}

/** A same-site path to return to, from a `return_to` query; anything else becomes `/`. */
export function safeReturnPath(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')
    ? value
    : '/';
}
