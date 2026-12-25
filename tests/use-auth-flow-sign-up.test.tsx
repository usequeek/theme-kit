// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthEmailRegisterStep } from '../components/auth/auth-email-register-step';
import { AuthFlowProvider, useAuthFlow } from '../hooks/use-auth-flow';
import { StorefrontProvider } from '../provider';
import { useAuthModalStore } from '../stores/auth-modal-store';
import { useUserStore } from '../stores/user-store';

/** Signing up on an ordinary store takes an email (and a password, for who wants one): no name, before or after the code. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let flow: ReturnType<typeof useAuthFlow>;
function Capture(): null {
  flow = useAuthFlow();
  return null;
}

const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
let refusesNameless = false;
const answer = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  localStorage.clear();
  calls.length = 0;
  refusesNameless = false;
  useUserStore.setState({ user: null, isAuthenticated: false });
  useAuthModalStore.setState({ isOpen: true });
  document.body.innerHTML = '<div id="root"></div>';
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url), 'https://store.test').pathname.replace(/^.*\/client\/auth/, '');
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({ path, body });
    if (path === '/email/verify-otp') return answer(200, { status: 'success', data: { needs_registration: true, verified_token: 'proof-1' } });
    if (path.startsWith('/email/register-')) {
      if (refusesNameless && !body.first_name) return answer(422, { message: 'The first name field is required.', errors: { first_name: ['The first name field is required.'] } });
      return answer(201, { status: 'success', data: { access_token: 'a', refresh_token: 'r', user: { id: 'u1', name: '', email: 'new@x.com', phone: null, avatar: null, profile_complete: false } } });
    }
    return answer(200, { status: 'success', data: { expires_in: 600, resend_in: 60 } });
  }));
  await act(async () => {
    createRoot(document.getElementById('root')!).render(
      <StorefrontProvider vendor={{ id: 'v1', slug: 'acme', name: 'Acme' } as never} config={{} as never} menus={[]} basePath="">
        <AuthFlowProvider><Capture /><AuthEmailRegisterStep /></AuthFlowProvider>
      </StorefrontProvider>,
    );
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

const typeCode = async (): Promise<void> => {
  await act(async () => { flow.setOtp('123456'); });
  await act(async () => { await flow.submitEmailVerifyOtp(); });
};

describe('signing up', () => {
  it('email and code: signed in, the box closed, no name step', async () => {
    await act(async () => { flow.setEmail('new@x.com'); });
    await act(async () => { await flow.submitEmailRequestOtp(); });
    await typeCode();

    expect(calls.map((call) => call.path)).toEqual(['/email/request-otp', '/email/verify-otp', '/email/register-otp']);
    expect(useUserStore.getState()).toMatchObject({ isAuthenticated: true, user: { id: 'u1', name: '', phone: '' } });
    expect(useAuthModalStore.getState().isOpen).toBe(false);
    expect(flow.step).not.toBe('signup');
  });

  it('with a password: the form asks the email and the password only', async () => {
    expect([...document.querySelectorAll('input')].map((input) => input.type)).toEqual(['email', 'password']);
    await act(async () => { flow.setEmail('new@x.com'); flow.setPassword('secret-pass'); });
    await act(async () => { await flow.submitEmailRegister(); });
    await typeCode();

    expect(calls.at(-1)).toMatchObject({ path: '/email/register-password', body: { email: 'new@x.com', password: 'secret-pass', verified_token: 'proof-1' } });
    expect(calls.at(-1)?.body).not.toHaveProperty('first_name');
    expect(useUserStore.getState().isAuthenticated).toBe(true);
  });

  it.each([['by code', false], ['with a password', true]])('an API that still wants a first name, %s: the name step finishes it with the same proof', async (_how, withPassword) => {
    refusesNameless = true;
    await act(async () => { flow.setEmail('new@x.com'); flow.setPassword(withPassword ? 'secret-pass' : ''); });
    await act(async () => { await (withPassword ? flow.submitEmailRegister() : flow.submitEmailRequestOtp()); });
    await typeCode();
    expect(flow.step).toBe('signup');
    expect(flow.error).toBeNull();
    expect(useUserStore.getState().isAuthenticated).toBe(false);

    await act(async () => { flow.setFirstName('Ada'); });
    await act(async () => { await flow.submitRegister(); });
    expect(calls.at(-1)).toMatchObject({ path: withPassword ? '/email/register-password' : '/email/register-otp', body: { first_name: 'Ada', verified_token: 'proof-1' } });
    expect(useUserStore.getState().isAuthenticated).toBe(true);
  });
});
