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
