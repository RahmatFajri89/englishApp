/**
 * Unit test `sessionStore` (task 11.1).
 *
 * Memastikan state volatile per-tab dapat di-set, di-patch, dan di-reset
 * tanpa pernah menyentuh IndexedDB.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { useSessionStore, type AttemptDraft } from './sessionStore';

function resetStore(): void {
  useSessionStore.setState({
    currentAttempt: null,
    recordingBlob: null,
    currentConversationSession: null,
  });
}

beforeEach(() => {
  resetStore();
});

const DRAFT: AttemptDraft = {
  attemptId: 'a-1',
  exerciseId: 'ex-1',
  startedAt: '2025-02-01T10:00:00.000Z',
};

describe('sessionStore.currentAttempt', () => {
  it('setCurrentAttempt menyimpan draft', () => {
    useSessionStore.getState().setCurrentAttempt(DRAFT);
    expect(useSessionStore.getState().currentAttempt).toEqual(DRAFT);
  });

  it('patchCurrentAttempt menggabungkan field baru', () => {
    useSessionStore.getState().setCurrentAttempt(DRAFT);
    useSessionStore
      .getState()
      .patchCurrentAttempt({ text: 'draft text' });

    const a = useSessionStore.getState().currentAttempt;
    expect(a?.attemptId).toBe('a-1');
    expect(a?.text).toBe('draft text');
  });

  it('patchCurrentAttempt no-op saat draft belum ada', () => {
    useSessionStore.getState().patchCurrentAttempt({ text: 'x' });
    expect(useSessionStore.getState().currentAttempt).toBeNull();
  });
});

describe('sessionStore.recordingBlob', () => {
  it('setRecordingBlob dan clearRecordingBlob', () => {
    const blob = new Blob(['audio-bytes'], { type: 'audio/webm' });
    useSessionStore.getState().setRecordingBlob(blob);
    expect(useSessionStore.getState().recordingBlob).toBe(blob);

    useSessionStore.getState().clearRecordingBlob();
    expect(useSessionStore.getState().recordingBlob).toBeNull();
  });
});

describe('sessionStore.clearSession', () => {
  it('reset semua field volatile', () => {
    useSessionStore.getState().setCurrentAttempt(DRAFT);
    useSessionStore
      .getState()
      .setRecordingBlob(new Blob(['x'], { type: 'audio/webm' }));
    useSessionStore.getState().setConversationSession({
      id: 'cs-1',
      scenario: 'small_talk',
      startedAt: '2025-02-01T10:00:00.000Z',
      turns: 0,
    });

    useSessionStore.getState().clearSession();

    const s = useSessionStore.getState();
    expect(s.currentAttempt).toBeNull();
    expect(s.recordingBlob).toBeNull();
    expect(s.currentConversationSession).toBeNull();
  });
});
