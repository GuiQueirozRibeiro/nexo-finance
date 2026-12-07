/**
 * Cadastro dos aparelhos que recebem push: `users/{uid}/devices/{id}`.
 *
 * - O id do documento é um hash do token, então o mesmo aparelho nunca aparece
 *   duas vezes e o token não fica exposto no caminho.
 * - Um token pertence a uma única conta: `push_tokens/{id}` guarda o dono.
 *   Se outra conta cadastra o mesmo token (troca de usuário no aparelho), o
 *   aparelho sai da conta anterior. Assim um celular nunca recebe alertas de
 *   duas contas.
 * - O nome do aparelho é limpo (só letras, números, espaço, hífen e ponto) e
 *   não entra no texto dos alertas.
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

/** Só letras, números, espaço, hífen e ponto; até 40 caracteres. */
export function sanitizeDeviceName(raw: unknown, platform: DevicePlatform): string {
  const fallback = platform === 'ios' ? 'iPhone' : 'Android';
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} .-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  return cleaned.length >= 2 ? cleaned : fallback;
}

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
  const name = sanitizeDeviceName(body.deviceName, body.platform);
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
const TOKEN_OWNERS = 'push_tokens';

export class FirestoreDeviceRegistry implements DeviceRegistry {
  readonly kind = 'firestore' as const;
  constructor(private readonly db: Firestore) {}

  private ref(uid: string, token: string) {
    return this.db.collection('users').doc(uid).collection(DEVICES).doc(deviceIdForToken(token));
  }

  private ownerRef(token: string) {
    return this.db.collection(TOKEN_OWNERS).doc(deviceIdForToken(token));
  }

  async register(uid: string, device: DeviceRegistration, now = new Date()): Promise<boolean> {
    const ref = this.ref(uid, device.expoPushToken);
    const ownerRef = this.ownerRef(device.expoPushToken);
    const iso = now.toISOString();
    return this.db.runTransaction(async (tx) => {
      const [snap, owner] = await Promise.all([tx.get(ref), tx.get(ownerRef)]);
      const previousUid = owner.exists ? owner.get('uid') : null;
      if (typeof previousUid === 'string' && previousUid !== uid) {
        tx.delete(this.ref(previousUid, device.expoPushToken));
      }
      tx.set(ownerRef, { uid, updatedAtIso: iso });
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
    const ownerRef = this.ownerRef(token);
    await this.db.runTransaction(async (tx) => {
      const owner = await tx.get(ownerRef);
      tx.delete(this.ref(uid, token));
      if (owner.exists && owner.get('uid') === uid) tx.delete(ownerRef);
    });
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
  private readonly owners = new Map<string, string>();

  async register(uid: string, device: DeviceRegistration, now = new Date()): Promise<boolean> {
    const devices = this.data.get(uid) ?? new Map<string, StoredDevice>();
    this.data.set(uid, devices);
    const id = deviceIdForToken(device.expoPushToken);
    const previousUid = this.owners.get(id);
    if (previousUid && previousUid !== uid) this.data.get(previousUid)?.delete(id);
    this.owners.set(id, uid);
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
    const id = deviceIdForToken(token);
    this.data.get(uid)?.delete(id);
    if (this.owners.get(id) === uid) this.owners.delete(id);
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
