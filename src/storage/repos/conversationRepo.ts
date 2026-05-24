/**
 * Repositori sesi percakapan dan turn (Conversation Tutor).
 *
 * Memenuhi Req 8.x dan Req 8.8 (riwayat tetap tersimpan saat offline).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type {
  ConversationSession,
  ConversationSummary,
  ConversationTurn,
} from '@/domain/entities';

/**
 * Buat sesi baru. `id` dan `startedAt` dapat diberikan pemanggil; default ke
 * UUID-like timestamp (single-user, collision sangat tidak mungkin).
 */
export function createSession(args: {
  id?: string;
  scenario: string;
  startedAt?: string;
}): Promise<Result<ConversationSession, StorageError>> {
  const session: ConversationSession = {
    id: args.id ?? `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    scenario: args.scenario,
    startedAt: args.startedAt ?? new Date().toISOString(),
    turns: 0,
  };
  return wrap(async () => {
    await db.conversationSessions.add(session);
    return session;
  });
}

/**
 * Tambah satu turn dan increment counter `turns` di sesi.
 *
 * `turn.turnIndex` diabaikan jika tidak diberikan: index berikutnya diambil
 * dari counter sesi sehingga monoton dan tanpa gap.
 */
export function appendTurn(
  sessionId: string,
  turn: Omit<ConversationTurn, 'id' | 'sessionId' | 'turnIndex' | 'createdAt'> & {
    turnIndex?: number;
    createdAt?: string;
  },
): Promise<Result<ConversationTurn, StorageError>> {
  return wrap(async () => {
    return db.transaction(
      'rw',
      db.conversationSessions,
      db.conversationTurns,
      async () => {
        const session = await db.conversationSessions.get(sessionId);
        if (!session) {
          const err = new Error(`ConversationSession ${sessionId} tidak ditemukan`);
          err.name = 'NotFoundError';
          throw err;
        }
        const turnIndex = turn.turnIndex ?? session.turns;
        const record = {
          sessionId,
          turnIndex,
          speaker: turn.speaker,
          text: turn.text,
          createdAt: turn.createdAt ?? new Date().toISOString(),
          ...(turn.audioRef !== undefined ? { audioRef: turn.audioRef } : {}),
          ...(turn.errorCategoriesDetected !== undefined
            ? { errorCategoriesDetected: turn.errorCategoriesDetected }
            : {}),
          ...(turn.newVocab !== undefined ? { newVocab: turn.newVocab } : {}),
        } as Omit<ConversationTurn, 'id'>;
        const id = (await db.conversationTurns.add(
          record as ConversationTurn,
        )) as number;
        await db.conversationSessions.put({
          ...session,
          turns: turnIndex + 1,
        });
        return { ...record, id } as ConversationTurn;
      },
    );
  });
}

/** Tutup sesi: tetapkan `endedAt` dan simpan ringkasan akhir. */
export function closeSession(
  sessionId: string,
  summary: ConversationSummary,
  endedAt?: string,
): Promise<Result<ConversationSession, StorageError>> {
  return wrap(async () => {
    const existing = await db.conversationSessions.get(sessionId);
    if (!existing) {
      const err = new Error(`ConversationSession ${sessionId} tidak ditemukan`);
      err.name = 'NotFoundError';
      throw err;
    }
    const next: ConversationSession = {
      ...existing,
      endedAt: endedAt ?? new Date().toISOString(),
      summary,
    };
    await db.conversationSessions.put(next);
    return next;
  });
}

/**
 * Daftar sesi terurut menurun berdasarkan `startedAt` (paling baru dulu).
 * Limit opsional untuk paginasi sederhana di History.
 */
export function listSessions(
  opts: { limit?: number; offset?: number } = {},
): Promise<Result<ConversationSession[], StorageError>> {
  const { limit, offset = 0 } = opts;
  return wrap(async () => {
    let collection = db.conversationSessions
      .orderBy('startedAt')
      .reverse();
    if (offset > 0) collection = collection.offset(offset);
    if (limit !== undefined) collection = collection.limit(limit);
    return collection.toArray();
  });
}
