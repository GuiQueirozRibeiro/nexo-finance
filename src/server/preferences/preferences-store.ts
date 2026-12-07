/**
 * Onde as preferências ficam: Firestore (`user_preferences/{uid}`) com a
 * service account; em memória sem ela (desenvolvimento e testes).
 */

import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '@/server/firebase/admin';
import {
  DEFAULT_PREFERENCES,
  type StoredPreferences,
  materializePending,
  parseStoredPreferences,
} from './user-preferences';

export interface PreferencesStore {
  readonly kind: 'firestore' | 'memory';
  /** Já com aumentos vencidos aplicados. Lança erro se o banco não responder. */
  get(uid: string, now?: Date): Promise<StoredPreferences>;
  set(uid: string, prefs: StoredPreferences): Promise<void>;
}

const COLLECTION = 'user_preferences';

export class FirestorePreferencesStore implements PreferencesStore {
  readonly kind = 'firestore' as const;
  constructor(private readonly db: Firestore) {}

  async get(uid: string, now = new Date()): Promise<StoredPreferences> {
    const snap = await this.db.collection(COLLECTION).doc(uid).get();
    return materializePending(snap.exists ? parseStoredPreferences(snap.data()) : DEFAULT_PREFERENCES, now);
  }

  async set(uid: string, prefs: StoredPreferences): Promise<void> {
    await this.db.collection(COLLECTION).doc(uid).set({ ...prefs });
  }
}

export class MemoryPreferencesStore implements PreferencesStore {
  readonly kind = 'memory' as const;
  private readonly data = new Map<string, StoredPreferences>();

  async get(uid: string, now = new Date()): Promise<StoredPreferences> {
    return materializePending(this.data.get(uid) ?? DEFAULT_PREFERENCES, now);
  }

  async set(uid: string, prefs: StoredPreferences): Promise<void> {
    this.data.set(uid, prefs);
  }
}

let memoryStore: MemoryPreferencesStore | null = null;

export function getPreferencesStore(): PreferencesStore {
  const db = getAdminFirestore();
  if (db) return new FirestorePreferencesStore(db);
  memoryStore ??= new MemoryPreferencesStore();
  return memoryStore;
}
