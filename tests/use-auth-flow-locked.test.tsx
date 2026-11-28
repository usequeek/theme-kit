// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthFlowProvider, lockedReturnTo, useAuthFlow } from '../hooks/use-auth-flow';
import { StorefrontProvider } from '../provider';
import { enterLockedPagesMode } from '../sdk/queek-client';

/**
 * A locked-pages store's sign-in page (G7): the typed values go to the store's own session handler with the page's form token,
 * never to the API from the browser, no token is stored, and a successful step goes back to `return_to` with a full navigation.
 */

const { assign } = vi.hoisted(() => ({ assign: vi.fn() }));
vi.mock('../utils/navigate', () => ({ navigateTo: assign }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
let flow: ReturnType<typeof useAuthFlow>;

function Capture(): null {
  flow = useAuthFlow();
  return null;
}

beforeEach(async () => {
  localStorage.clear();
  document.body.innerHTML = '<script type="application/json" id="qk-page">{"form_token":"ft-9","kind":"signin"}</script><div id="root"></div>';
  window.history.replaceState(null, '', '/auth/login?return_to=%2Fcheckout');
  vi.stubGlobal('fetch', fetchMock);
  enterLockedPagesMode({ signIn: '/auth/login', logout: '/account/logout', session: '/auth/session' });
  await act(async () => {
    createRoot(document.getElementById('root')!).render(
      <StorefrontProvider vendor={{ id: 'v1', slug: 'acme', name: 'Acme' } as never} config={{} as never} menus={[]} basePath="">
        <AuthFlowProvider><Capture /></AuthFlowProvider>
      </StorefrontProvider>,
    );
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  assign.mockReset();
  fetchMock.mockReset();
});

const answer = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('useAuthFlow on a locked-pages store', () => {
  it('email + password goes to the handler, nothing is stored, then back to return_to', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { ok: true, needs_profile: false }));
    await act(async () => { flow.setEmail('ada@gmail.com'); flow.setPassword('secret-pass'); });
    await act(async () => { await flow.submitEmailLogin(); });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/auth/session/email-login');
    expect(JSON.parse(String(init.body))).toEqual({ payload: { email: 'ada@gmail.com', password: 'secret-pass' }, form_token: 'ft-9' });
    expect(assign).toHaveBeenCalledWith('/checkout');
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('the email code for a new shopper moves to the name step; registering finishes on the handler', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { ok: true, needs_registration: true, verified_token: 'proof-1' })).mockResolvedValueOnce(answer(200, { ok: true }));
    await act(async () => { flow.setEmail('new@x.com'); flow.setOtp('123456'); });
    await act(async () => { await flow.submitEmailVerifyOtp(); });
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).payload).toEqual({ email: 'new@x.com', otp_code: '123456' });
    expect(flow.step).toBe('signup');
    await act(async () => { flow.setFirstName('Ada'); });
    await act(async () => { await flow.submitRegister(); });
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('/auth/session/email-register-otp');
    expect(JSON.parse(String(init.body)).payload).toEqual({ first_name: 'Ada', verified_token: 'proof-1' });
    expect(assign).toHaveBeenCalledWith('/checkout');
  });

  it('a refusal shows the same message as the API path and stays on the page', async () => {
    fetchMock.mockResolvedValueOnce(answer(422, { ok: false, error: 'invalid_credentials', message: 'Wrong' }));
    await act(async () => { flow.setEmail('ada@gmail.com'); flow.setPassword('bad-pass-1'); });
    await act(async () => { await flow.submitEmailLogin(); });
    expect(flow.error).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('return_to is relative only', () => {
    expect(lockedReturnTo('?return_to=%2Faccount%2Forders')).toBe('/account/orders');
    for (const bad of ['?return_to=https%3A%2F%2Fevil.example', '?return_to=%2F%2Fevil.example', '?return_to=%2F%5Cevil', '']) expect(lockedReturnTo(bad), bad).toBe('/');
  });
});
