// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitForSectionSettled } from '../edit-mode-active';

/** Qee capture of a section waits while its latest draft is still rendering (`data-qk-pending`), at most 2 s. */
describe('capture waits on data-qk-pending', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves at once for a settled section (every React theme section)', async () => {
    const el = document.createElement('div');
    el.innerHTML = '<p>ready</p>';
    let done = false;
    await waitForSectionSettled(el).then(() => (done = true));
    expect(done).toBe(true);
  });

  it('waits until the pending attribute clears', async () => {
    const el = document.createElement('div');
    el.innerHTML = '<div class="qk-section" data-qk-pending="1"><p>old</p></div>';
    document.body.appendChild(el);
    let done = false;
    const waiting = waitForSectionSettled(el, 5000).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    el.querySelector('.qk-section')!.removeAttribute('data-qk-pending');
    await waiting;
    expect(done).toBe(true);
    el.remove();
  });

  it('gives up after the cap so a capture always happens', async () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    el.setAttribute('data-qk-pending', '1');
    let done = false;
    const waiting = waitForSectionSettled(el).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(done).toBe(true);
  });
});
