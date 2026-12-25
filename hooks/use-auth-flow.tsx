'use client';

import type { JSX } from 'react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { QueekSdkError, type EmailVerifyOtpResponse } from '@usequeek/client-sdk';
import { useIsThemePreview, useStorefront, useThemeStrings } from '../provider';
import { getQueekClient, isLockedPagesMode, postLockedSession, setAuthTokens } from '../sdk/queek-client';
import { useAuthModalStore } from '../stores/auth-modal-store';
import { useUserStore } from '../stores/user-store';
import { navigateTo } from '../utils/navigate';
import { safeRelativePath } from '../utils/safe-relative-path';

export type AuthStep =
  | 'email-otp'
  | 'email-otp-verify'
  | 'signup'
  | 'email-login'
  | 'email-register';

export interface AuthFlowState {
  step: AuthStep;
  otp: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  loading: boolean;
  error: string | null;
}

export interface AuthFlowActions {
  setOtp: (value: string) => void;
  setFirstName: (value: string) => void;
  setLastName: (value: string) => void;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  submitEmailRequestOtp: () => Promise<void>;
  submitEmailVerifyOtp: () => Promise<void>;
  submitRegister: () => Promise<void>;
  submitEmailLogin: () => Promise<void>;
  submitEmailRegister: () => Promise<void>;
  initiateGoogleAuth: () => Promise<void>;
  reset: () => void;
  goToEmailOtp: () => void;
  goToEmailLogin: () => void;
  goToEmailRegister: () => void;
}

export type AuthFlowValue = AuthFlowState & AuthFlowActions;

const EMAIL_OTP_LENGTH = 6;

interface PasswordAuthData {
  access_token: string;
  refresh_token: string;
  user: {
    id: string;
    name: string;
    first_name?: string | null;
    last_name?: string | null;
    email: string | null;
    phone?: string | null;
    avatar: string | null;
    profile_complete?: boolean;
  };
}

export function mapEmailError(err: unknown, t: (key: string) => string): string {
  if (err instanceof QueekSdkError) {
    switch (err.code) {
      case 'invalid_credentials':
        return t('auth.error.credentials');
      case 'login_mode_mismatch':
        return t('auth.error.method');
      case 'account_already_exists':
        return t('auth.error.exists');
      case 'phone_already_exists':
        return t('auth.error.phone');
      case 'otp_resend_too_soon':
        return t('auth.error.resend');
      case 'invalid_otp':
        return t('auth.error.code');
      default:
        return err.message || t('auth.error.generic');
    }
  }
  return t('auth.error.generic');
}

/**
 * A locked-pages store's sign-in step (G7): the typed values go to the store's own `/auth/session/<action>`, whose server
 * signs in with the API and keeps the session in HttpOnly cookies. The page never holds a token. Throws a QueekSdkError shaped
 * like the API's refusal, so the same messages show.
 */
async function lockedSignInStep(action: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await postLockedSession(action, { payload });
  if (result.status === 200 && result.body.ok === true) return result.body;
  const code = typeof result.body.error === 'string' ? result.body.error : 'unknown';
  const message = typeof result.body.message === 'string' ? result.body.message : '';

  throw new QueekSdkError(message, code, result.status, { errors: result.body.errors });
}

/** An API that still requires a first name makes no account without one; its refusal spends nothing, so the name step can go on with the same proof. */
function asksForAName(err: unknown): boolean {
  return err instanceof QueekSdkError && err.status === 422 && /"first_name"/.test(JSON.stringify([err.errors, err.details]) ?? '');
}

/**
 * After a locked-pages store's sign-in: back to the page that asked (`return_to`), a full navigation, so the page loads with its
 * session from the server. The one shared validator (`safeRelativePath`): anything that could leave the store becomes `/`.
 */
export function lockedReturnTo(search: string): string {
  return safeRelativePath(new URLSearchParams(search).get('return_to'));
}

/**
 * Where a store's Google sign-in starts: `<basePath>/auth/google?return_to=<this page>`. `return_to` is the page's own
 * path and query, relative (the handler accepts nothing else), so the shopper comes back where they were.
 */
export function googleSignInStartHref(basePath: string, location: Pick<Location, 'pathname' | 'search'>): string {
  const returnTo = `${location.pathname || '/'}${location.search}`;

  return `${basePath}/auth/google?return_to=${encodeURIComponent(returnTo)}`;
}

const AuthFlowContext = createContext<AuthFlowValue | null>(null);

export function AuthFlowProvider({ children }: { children: ReactNode }): JSX.Element {
  const { vendor, basePath } = useStorefront();
  const t = useThemeStrings();
  const isThemePreview = useIsThemePreview();
  const closeModal = useAuthModalStore((s) => s.close);
  const setUser = useUserStore((s) => s.setUser);

  const [step, setStep] = useState<AuthStep>('email-otp');
  const [otp, setOtp] = useState('');
  const [verifiedToken, setVerifiedToken] = useState(''); // email OTP flow: server-issued token
  // Password sign-up: the address is proven by the same email code first; the typed name/password wait here until it is.
  const [passwordSignup, setPasswordSignup] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function blockPreview(): boolean {
    if (!isThemePreview) return false;
    setError(t('auth.error.preview'));
    return true;
  }

  function applyUser(u: { id: string; name: string; first_name?: string | null; last_name?: string | null; email: string | null; phone?: string | null; avatar: string | null; profile_complete?: boolean }): void {
    setUser({
      id: u.id,
      name: u.name,
      first_name: u.first_name ?? '',
      last_name: u.last_name ?? '',
      email: u.email,
      phone: u.phone ?? '',
      avatar: u.avatar,
      profile_complete: u.profile_complete ?? Boolean(u.phone),
    });
  }

  // The Google return lands on the storefront's own /auth/callback page (G7 S1), which redeems the code server-side.

  // ── Email OTP flow (primary) ──────────────────────────────────────────────

  const submitEmailRequestOtp = async (): Promise<void> => {
    if (blockPreview()) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return;
    setError(null);
    setLoading(true);
    try {
      const client = getQueekClient(vendor.slug ?? undefined);
      await client.auth.emailRequestOtp({ email: trimmedEmail });
      setOtp('');
      setStep('email-otp-verify');
    } catch (err) {
      setError(mapEmailError(err, t));
    } finally {
      setLoading(false);
    }
  };

  const finishLockedSignIn = (): void => {
    navigateTo(lockedReturnTo(window.location.search));
  };

  /**
   * Makes the account of a new address, proven by its code, and signs it in. Nobody is asked for a name to sign in: checkout takes one where a
   * delivery needs it. The proof is the only way to name an address: the server refuses a sign-up without it.
   */
  const createAccount = async (proof: string): Promise<void> => {
    const names = { first_name: firstName.trim() || undefined, last_name: lastName.trim() || undefined };
    const withPassword = { ...names, email: email.trim(), password, phone: '' };
    if (isLockedPagesMode()) {
      await (passwordSignup
        ? lockedSignInStep('email-register-password', { ...withPassword, verified_token: proof })
        : lockedSignInStep('email-register-otp', { ...names, verified_token: proof }));
      finishLockedSignIn();
      return;
    }
    const client = getQueekClient(vendor.slug ?? undefined);
    if (passwordSignup) {
      const res = await client.post<PasswordAuthData>('/client/auth/email/register-password', { ...withPassword, platform: 'client_web', verified_token: proof });
      setAuthTokens(res.data.access_token, res.data.refresh_token);
      applyUser(res.data.user);
    } else {
      // tokens already persisted by SDK
      applyUser((await client.auth.emailRegisterOtp({ firstName: firstName.trim(), lastName: lastName.trim() || undefined, verifiedToken: proof })).user);
    }
    setPasswordSignup(false);
    closeModal();
  };

  /** The code was right and the address is new: the account is made at once; only an older API still sends the shopper to the name step. */
  const registerProven = async (proof: string): Promise<void> => {
    setVerifiedToken(proof);
    try {
      await createAccount(proof);
    } catch (err) {
      if (!asksForAName(err)) throw err;
      setStep('signup');
    }
  };

  const submitEmailVerifyOtp = async (): Promise<void> => {
    if (blockPreview()) return;
    if (otp.length < EMAIL_OTP_LENGTH) return;
    setError(null);
    setLoading(true);
    if (isLockedPagesMode()) {
      try {
        const data = await lockedSignInStep('email-verify-otp', { email: email.trim(), otp_code: otp });
        if (data.needs_registration === true) {
          await registerProven(typeof data.verified_token === 'string' ? data.verified_token : '');
          return;
        }
        finishLockedSignIn();
      } catch (err) {
        setError(mapEmailError(err, t));
        setOtp('');
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      const client = getQueekClient(vendor.slug ?? undefined);
      const data: EmailVerifyOtpResponse = await client.auth.emailVerifyOtp({
        email: email.trim(),
        otpCode: otp,
      });
      if (data.needs_registration) {
        await registerProven(data.verified_token);
        return;
      }
      // tokens already persisted by SDK
      applyUser(data.user);
      setPasswordSignup(false);
      closeModal();
    } catch (err) {
      setError(mapEmailError(err, t));
      setOtp('');
    } finally {
      setLoading(false);
    }
  };

  // ── The name step (an older API only) ────────────────────────────────────

  const submitRegister = async (): Promise<void> => {
    if (blockPreview()) return;
    if (!firstName.trim()) {
      setError(t('auth.error.firstname'));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await createAccount(verifiedToken);
    } catch (err) {
      setError(err instanceof QueekSdkError && err.message ? err.message : t('auth.error.register'));
    } finally {
      setLoading(false);
    }
  };

  // ── Email password flow ───────────────────────────────────────────────────

  const submitEmailLogin = async (): Promise<void> => {
    if (blockPreview()) return;
    if (!email.trim() || !password) return;
    setError(null);
    setLoading(true);
    if (isLockedPagesMode()) {
      try {
        await lockedSignInStep('email-login', { email: email.trim(), password });
        finishLockedSignIn();
      } catch (err) {
        setError(mapEmailError(err, t));
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      const client = getQueekClient(vendor.slug ?? undefined);
      const res = await client.post<PasswordAuthData>('/client/auth/email/login', {
        email: email.trim(),
        password,
        platform: 'client_web',
      });
      setAuthTokens(res.data.access_token, res.data.refresh_token);
      applyUser(res.data.user);
      closeModal();
    } catch (err) {
      setError(mapEmailError(err, t));
    } finally {
      setLoading(false);
    }
  };

  const submitEmailRegister = async (): Promise<void> => {
    if (blockPreview()) return;
    if (!email.trim() || password.length < 8) return;
    setError(null);
    setLoading(true);
    try {
      const client = getQueekClient(vendor.slug ?? undefined);
      await client.auth.emailRequestOtp({ email: email.trim() });
      setOtp('');
      setPasswordSignup(true);
      setStep('email-otp-verify');
    } catch (err) {
      setError(mapEmailError(err, t));
    } finally {
      setLoading(false);
    }
  };

  // ── Google OAuth ──────────────────────────────────────────────────────────

  // The store's own /auth/google handler (G7 S1) starts Google on the server and keeps the flow's state in an HttpOnly cookie;
  // Google sends the shopper back to the store's /auth/callback landing, never to this page, so no code ever reaches it.
  const initiateGoogleAuth = async (): Promise<void> => {
    if (blockPreview()) return;
    setError(null);
    setLoading(true);
    navigateTo(googleSignInStartHref(basePath, window.location));
  };

  // ── Navigation ────────────────────────────────────────────────────────────

  const reset = (): void => {
    setStep('email-otp');
    setOtp('');
    setVerifiedToken('');
    setPasswordSignup(false);
    setFirstName('');
    setLastName('');
    setEmail('');
    setPassword('');
    setError(null);
    setLoading(false);
  };

  const goToEmailOtp = (): void => {
    setStep('email-otp');
    setOtp('');
    setVerifiedToken('');
    setPasswordSignup(false);
    setError(null);
  };

  const goToEmailLogin = (): void => {
    setStep('email-login');
    setPasswordSignup(false);
    setError(null);
  };

  const goToEmailRegister = (): void => {
    setStep('email-register');
    setPasswordSignup(false);
    setError(null);
  };

  const value: AuthFlowValue = {
    step,
    otp,
    firstName,
    lastName,
    email,
    password,
    loading,
    error,
    setOtp,
    setFirstName,
    setLastName,
    setEmail,
    setPassword,
    submitEmailRequestOtp,
    submitEmailVerifyOtp,
    submitRegister,
    submitEmailLogin,
    submitEmailRegister,
    initiateGoogleAuth,
    reset,
    goToEmailOtp,
    goToEmailLogin,
    goToEmailRegister,
  };

  return <AuthFlowContext.Provider value={value}>{children}</AuthFlowContext.Provider>;
}

export function useAuthFlow(): AuthFlowValue {
  const ctx = useContext(AuthFlowContext);
  if (!ctx) {
    throw new Error(
      'useAuthFlow() was called outside <AuthFlowProvider>. Render the auth step components inside <AuthFlow> (or wrap them in <AuthFlowProvider>).',
    );
  }
  return ctx;
}
