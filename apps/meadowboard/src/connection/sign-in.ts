import { ref, type Ref } from 'vue';
import { API_BASE, type Me } from './server.ts';

export type SignInStep = 'email' | 'code';

/** Why a step failed, as a locale key under `signIn.error`. */
export type SignInError = 'emailInvalid' | 'codeInvalid' | 'rateLimited' | 'unreachable';

export interface EmailCodeSignIn {
  step: Ref<SignInStep>;
  email: Ref<string>;
  code: Ref<string>;
  busy: Ref<boolean>;
  error: Ref<SignInError | undefined>;
  /** Asks the server to email a code to `email`, then moves to the code step. */
  requestCode(): Promise<void>;
  /** Signs in with `email` and `code`. Resolves with the caller on success. */
  verify(): Promise<Me | undefined>;
  /** Back to the email step, keeping the address. */
  changeEmail(): void;
}

/** A permissive check: the server validates the address; this only catches obvious typos. */
const EMAIL = /^[^\s@]+@[^\s@]+$/;

async function reasonOf(response: Response): Promise<string | undefined> {
  try {
    return ((await response.json()) as { reason_key?: string }).reason_key;
  } catch {
    return undefined;
  }
}

/**
 * Sign-in with an emailed code (`specs/auth.md`, Email codes). The server answers the request
 * for a code the same way whether or not the address belongs to anyone, so the code step never
 * says whether an account exists.
 */
export function useEmailCodeSignIn(fetchFn: typeof fetch = fetch): EmailCodeSignIn {
  const step = ref<SignInStep>('email');
  const email = ref('');
  const code = ref('');
  const busy = ref(false);
  const error = ref<SignInError>();

  async function post(path: string, body: object): Promise<Response | undefined> {
    try {
      return await fetchFn(`${API_BASE}${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      error.value = 'unreachable';
      return undefined;
    }
  }

  async function requestCode() {
    if (busy.value) return;
    const address = email.value.trim();
    error.value = EMAIL.test(address) && address.length <= 320 ? undefined : 'emailInvalid';
    if (error.value) return;
    busy.value = true;
    try {
      const response = await post('/auth/email-code', { email: address });
      if (!response) return;
      if (response.status === 202 || response.ok) {
        email.value = address;
        code.value = '';
        step.value = 'code';
      } else if (response.status === 429) error.value = 'rateLimited';
      else if (response.status === 400) error.value = 'emailInvalid';
      else error.value = 'unreachable';
    } finally {
      busy.value = false;
    }
  }

  async function verify(): Promise<Me | undefined> {
    if (busy.value) return undefined;
    const typed = code.value.trim();
    error.value = typed.length === 0 || typed.length > 32 ? 'codeInvalid' : undefined;
    if (error.value) return undefined;
    busy.value = true;
    try {
      const response = await post('/auth/email-code/verify', { email: email.value, code: typed });
      if (!response) return undefined;
      if (response.ok) return (await response.json()) as Me;
      if (response.status === 429) error.value = 'rateLimited';
      else if (response.status === 400 && (await reasonOf(response)) !== 'mutation.args_invalid')
        error.value = 'codeInvalid';
      else error.value = 'unreachable';
      return undefined;
    } catch {
      error.value = 'unreachable';
      return undefined;
    } finally {
      busy.value = false;
    }
  }

  function changeEmail() {
    step.value = 'email';
    code.value = '';
    error.value = undefined;
  }

  return { step, email, code, busy, error, requestCode, verify, changeEmail };
}
