/**
 * Cadastro dos aparelhos que recebem push: `users/{uid}/devices/{id}`.
 *
 * - O id do documento é um hash do token, então o mesmo aparelho nunca aparece
 *   duas vezes e o token não fica exposto no caminho.
 * - Gravado só pelo servidor (Admin SDK). Sem service account, usa memória
 *   (desenvolvimento e testes) e nenhum push sai.
 */

import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '@/server/firebase/admin';
import { isExpoPushToken } from './expo-push';

export type DevicePlatform = 'ios' | 'android';

export interface DeviceRegistration {
  readonly expoPushToken: string;
  readonly platform: DevicePlatform;
  readonly deviceName: string;
}

export interface StoredDevice extends DeviceRegistration {
  readonly id: string;
  readonly registeredAtIso: string;
  readonly lastSeenIso: string;
}

export type RegistrationInput =
  | { readonly ok: true; readonly value: DeviceRegistration }
  | { readonly ok: false; readonly error: string };

export function deviceIdForToken(token: string): string {
  return createHash('sha256').update(token.trim()).digest('hex').slice(0, 40);
}

/** Valida o corpo enviado pelo app. */
export function parseDeviceRegistration(raw: unknown): RegistrationInput {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: 'Payload inválido.' };
  }
  const body = raw as Record<string, unknown>;
  if (!isExpoPushToken(body.expoPushToken)) {
    return { ok: false, error: 'Token de push inválido.' };
  }
  if (body.platform !== 'ios' && body.platform !== 'android') {
    return { ok: false, error: 'Plataforma inválida.' };
  }
  const name =
    typeof body.deviceName === 'string' && body.deviceName.trim()
      ? body.deviceName.trim().slice(0, 60)
      : body.platform === 'ios'
        ? 'iPhone'
        : 'Android';
  return {
    ok: true,
    value: {
      expoPushToken: body.expoPushToken.trim(),
      platform: body.platform,
      deviceName: name,
    },
  };
}

export interface DeviceRegistry {
  readonly kind: 'firestore' | 'memory';
  /** Devolve `true` quando o aparelho é novo para esse usuário. */
  register(uid: string, device: DeviceRegistration, now?: Date): Promise<boolean>;
  unregister(uid: string, token: string): Promise<void>;
  list(uid: string): Promise<readonly StoredDevice[]>;
}

const DEVICES = 'devices';

export class FirestoreDeviceRegistry implements DeviceRegistry {
  readonly kind = 'firestore' as const;
  constructor(private readonly db: Firestore) {}

  private ref(uid: string, token: string) {
    return this.db.collection('users').doc(uid).collection(DEVICES).doc(deviceIdForToken(token));
  }

  async register(uid: string, device: DeviceRegistration, now = new Date()): Promise<boolean> {
    const ref = this.ref(uid, device.expoPushToken);
    const iso = now.toISOString();
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      tx.set(
        ref,
        {
          ...device,
          registeredAtIso: snap.exists ? snap.get('registeredAtIso') ?? iso : iso,
          lastSeenIso: iso,
        },
        { merge: true },
      );
      return !snap.exists;
    });
  }

  async unregister(uid: string, token: string): Promise<void> {
    await this.ref(uid, token).delete();
  }

  async list(uid: string): Promise<readonly StoredDevice[]> {
    const snap = await this.db.collection('users').doc(uid).collection(DEVICES).get();
    const out: StoredDevice[] = [];
    for (const doc of snap.docs) {
      const data = doc.data();
      if (!isExpoPushToken(data.expoPushToken)) continue;
      out.push({
        id: doc.id,
        expoPushToken: data.expoPushToken,
        platform: data.platform === 'android' ? 'android' : 'ios',
        deviceName: typeof data.deviceName === 'string' ? data.deviceName : 'Aparelho',
        registeredAtIso: typeof data.registeredAtIso === 'string' ? data.registeredAtIso : '',
        lastSeenIso: typeof data.lastSeenIso === 'string' ? data.lastSeenIso : '',
      });
    }
    return out;
  }
}

export class MemoryDeviceRegistry implements DeviceRegistry {
  readonly kind = 'memory' as const;
  private readonly data = new Map<string, Map<string, StoredDevice>>();

  async register(uid: string, device: DeviceRegistration, now = new Date()): Promise<boolean> {
    const devices = this.data.get(uid) ?? new Map<string, StoredDevice>();
    this.data.set(uid, devices);
    const id = deviceIdForToken(device.expoPushToken);
    const existing = devices.get(id);
    const iso = now.toISOString();
    devices.set(id, {
      ...device,
      id,
      registeredAtIso: existing?.registeredAtIso ?? iso,
      lastSeenIso: iso,
    });
    return !existing;
  }

  async unregister(uid: string, token: string): Promise<void> {
    this.data.get(uid)?.delete(deviceIdForToken(token));
  }

  async list(uid: string): Promise<readonly StoredDevice[]> {
    return [...(this.data.get(uid)?.values() ?? [])];
  }
}

let memoryRegistry: MemoryDeviceRegistry | null = null;

export function getDeviceRegistry(): DeviceRegistry {
  const db = getAdminFirestore();
  if (db) return new FirestoreDeviceRegistry(db);
  memoryRegistry ??= new MemoryDeviceRegistry();
  return memoryRegistry;
}
