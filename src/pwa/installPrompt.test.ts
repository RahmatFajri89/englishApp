/**
 * Unit tests untuk `installPrompt.ts` (task 13.2).
 *
 * Validates Requirements 10.8, 12.4.
 *
 * Test ini memverifikasi:
 *   1. Modul mendaftar listener `beforeinstallprompt` saat di-import
 *      dan menangkap event yang dipancarkan window.
 *   2. `getInstallPromptHandle()` mengembalikan `null` sebelum event
 *      diterima, dan handle dengan `canInstall=true` setelahnya.
 *   3. Memanggil `prompt()` memicu `event.prompt()` lalu meneruskan
 *      outcome `accepted`/`dismissed` dari `userChoice`.
 *   4. Setelah event dikonsumsi, handle berikutnya `null` (W3C melarang
 *      reuse event).
 *   5. Event `appinstalled` membersihkan state (canInstall → false).
 *   6. Hook `useInstallPrompt` reaktif: berubah saat event datang dan
 *      saat dikonsumsi.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetInstallPromptForTests,
  getInstallPromptHandle,
  useInstallPrompt,
  type InstallOutcome,
} from './installPrompt';

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

interface FakePromptEvent extends Event {
  platforms: string[];
  userChoice: Promise<{ outcome: InstallOutcome; platform: string }>;
  prompt: ReturnType<typeof vi.fn>;
}

/**
 * Buat fake `BeforeInstallPromptEvent`. jsdom tidak mengenal tipe
 * `BeforeInstallPromptEvent`, jadi kita berikan shape minimum yang
 * dipakai modul.
 */
function makeFakePromptEvent(outcome: InstallOutcome): FakePromptEvent {
  const ev = new Event('beforeinstallprompt') as FakePromptEvent;
  ev.platforms = ['web'];
  ev.userChoice = Promise.resolve({ outcome, platform: 'web' });
  ev.prompt = vi.fn().mockResolvedValue(undefined);
  return ev;
}

function dispatchInstallEvent(ev: FakePromptEvent): void {
  window.dispatchEvent(ev);
}

beforeEach(() => {
  // Mulai setiap test dari state bersih. Listener level-modul tetap
  // terpasang (di-attach saat modul pertama kali di-import) sehingga
  // event yang dipancarkan ulang ke `window` akan ditangkap kembali.
  __resetInstallPromptForTests();
});

afterEach(() => {
  __resetInstallPromptForTests();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */
/* getInstallPromptHandle                                             */
/* ------------------------------------------------------------------ */

describe('getInstallPromptHandle', () => {
  it('mengembalikan null sebelum browser memancarkan event', async () => {
    const handle = await getInstallPromptHandle();
    expect(handle).toBeNull();
  });

  it('mengembalikan handle setelah event beforeinstallprompt diterima', async () => {
    const ev = makeFakePromptEvent('accepted');
    dispatchInstallEvent(ev);

    const handle = await getInstallPromptHandle();
    expect(handle).not.toBeNull();
    expect(handle?.canInstall).toBe(true);
  });

  it('memanggil event.preventDefault sehingga banner default Chromium ditahan', () => {
    const ev = makeFakePromptEvent('accepted');
    const spy = vi.spyOn(ev, 'preventDefault');
    dispatchInstallEvent(ev);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('prompt() meneruskan outcome accepted dari userChoice', async () => {
    const ev = makeFakePromptEvent('accepted');
    dispatchInstallEvent(ev);

    const handle = await getInstallPromptHandle();
    const outcome = await handle?.prompt();
    expect(outcome).toBe('accepted');
    expect(ev.prompt).toHaveBeenCalledTimes(1);
  });

  it('prompt() meneruskan outcome dismissed dari userChoice', async () => {
    const ev = makeFakePromptEvent('dismissed');
    dispatchInstallEvent(ev);

    const handle = await getInstallPromptHandle();
    expect(await handle?.prompt()).toBe('dismissed');
  });

  it('event hanya dapat dipakai sekali (handle berikutnya null)', async () => {
    const ev = makeFakePromptEvent('accepted');
    dispatchInstallEvent(ev);

    const handle = await getInstallPromptHandle();
    await handle?.prompt();

    const afterPrompt = await getInstallPromptHandle();
    expect(afterPrompt).toBeNull();
  });

  it('event "appinstalled" membersihkan state walau prompt belum dipanggil', async () => {
    dispatchInstallEvent(makeFakePromptEvent('accepted'));
    expect((await getInstallPromptHandle())?.canInstall).toBe(true);

    window.dispatchEvent(new Event('appinstalled'));

    expect(await getInstallPromptHandle()).toBeNull();
  });

  it('error pada event.prompt() di-treat sebagai dismissed dan state dibersihkan', async () => {
    const ev = makeFakePromptEvent('accepted');
    ev.prompt = vi.fn().mockRejectedValue(new Error('user-agent denied'));
    dispatchInstallEvent(ev);

    const handle = await getInstallPromptHandle();
    expect(await handle?.prompt()).toBe('dismissed');
    expect(await getInstallPromptHandle()).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* useInstallPrompt hook                                              */
/* ------------------------------------------------------------------ */

describe('useInstallPrompt', () => {
  it('canInstall=false sebelum event, true setelah event datang', () => {
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.canInstall).toBe(false);

    act(() => {
      dispatchInstallEvent(makeFakePromptEvent('accepted'));
    });
    expect(result.current.canInstall).toBe(true);
  });

  it('canInstall kembali ke false setelah prompt() dikonsumsi', async () => {
    const ev = makeFakePromptEvent('accepted');
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      dispatchInstallEvent(ev);
    });
    expect(result.current.canInstall).toBe(true);

    await act(async () => {
      await result.current.prompt();
    });
    expect(result.current.canInstall).toBe(false);
  });

  it('multiple subscribers (instance hook) tersinkronisasi', () => {
    const { result: a } = renderHook(() => useInstallPrompt());
    const { result: b } = renderHook(() => useInstallPrompt());

    expect(a.current.canInstall).toBe(false);
    expect(b.current.canInstall).toBe(false);

    act(() => {
      dispatchInstallEvent(makeFakePromptEvent('accepted'));
    });

    expect(a.current.canInstall).toBe(true);
    expect(b.current.canInstall).toBe(true);
  });
});
