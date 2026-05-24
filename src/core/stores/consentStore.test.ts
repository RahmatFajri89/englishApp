/**
 * Unit test `consentStore` (task 11.1).
 *
 * Memvalidasi Req 11.2, 11.3:
 * - `grant()` dan `revoke()` mengubah state in-memory dan persist ke
 *   `consentRepo`.
 * - `hydrate()` memuat status dari IndexedDB.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import { useConsentStore } from './consentStore';

async function resetDb(): Promise<void> {
  await db.consent.clear();
}

function resetStore(): void {
  useConsentStore.setState({
    granted: false,
    grantedAt: null,
    revokedAt: null,
    policyVersion: null,
    hydrated: false,
    lastError: null,
  });
}

beforeEach(async () => {
  resetStore();
  await resetDb();
});

afterEach(async () => {
  await resetDb();
});

describe('consentStore.grant', () => {
  it('persist persetujuan dan set state granted=true', async () => {
    await useConsentStore.getState().grant();

    const s = useConsentStore.getState();
    expect(s.granted).toBe(true);
    expect(s.grantedAt).toBeTruthy();
    expect(s.policyVersion).toBe('1.0.0');

    const persisted = await db.consent.get('consent');
    expect(persisted?.granted).toBe(true);
  });

  it('menerima override policyVersion', async () => {
    await useConsentStore.getState().grant('2.0.0');
    expect(useConsentStore.getState().policyVersion).toBe('2.0.0');
  });
});

describe('consentStore.revoke', () => {
  it('toggle granted ke false dan set revokedAt', async () => {
    await useConsentStore.getState().grant();
    await useConsentStore.getState().revoke();

    const s = useConsentStore.getState();
    expect(s.granted).toBe(false);
    expect(s.revokedAt).toBeTruthy();

    const persisted = await db.consent.get('consent');
    expect(persisted?.granted).toBe(false);
  });
});

describe('consentStore.hydrate', () => {
  it('memuat record consent dari IndexedDB', async () => {
    await db.consent.put({
      id: 'consent',
      granted: true,
      grantedAt: '2025-01-01T00:00:00.000Z',
      policyVersion: '1.0.0',
    });

    await useConsentStore.getState().hydrate();

    const s = useConsentStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.granted).toBe(true);
    expect(s.grantedAt).toBe('2025-01-01T00:00:00.000Z');
  });

  it('default tidak granted saat record kosong', async () => {
    await useConsentStore.getState().hydrate();
    expect(useConsentStore.getState().granted).toBe(false);
    expect(useConsentStore.getState().hydrated).toBe(true);
  });
});
