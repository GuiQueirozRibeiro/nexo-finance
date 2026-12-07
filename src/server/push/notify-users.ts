/**
 * Envia um alerta a todos os aparelhos de uma lista de usuários.
 *
 * - `dedupeKey` evita push repetido quando o Asaas reenvia o mesmo evento ou
 *   quando duas instâncias do servidor recebem o evento ao mesmo tempo: a
 *   primeira cria `push_dispatch/{dedupeKey}` e as outras desistem.
 * - Tokens que a Expo diz não existirem mais são apagados do cadastro.
 * - Nunca lança erro: falha de push não pode derrubar o webhook nem a rota.
 */

import { getAdminFirestore } from '@/server/firebase/admin';
import { type DeviceRegistry, getDeviceRegistry } from './device-registry';
import {
  type PushNotification,
  type PushSendResult,
  buildPushMessages,
  sendExpoPush,
} from './expo-push';

export interface NotifyOptions {
  readonly dedupeKey?: string;
  /** Token que não deve receber (por exemplo, o aparelho que acabou de se cadastrar). */
  readonly exceptToken?: string;
  readonly registry?: DeviceRegistry;
  readonly send?: typeof sendExpoPush;
  readonly claimDedupe?: (key: string) => Promise<boolean>;
}

const EMPTY: PushSendResult = { sent: 0, failed: 0, invalidTokens: [] };

/** Cria o registro de envio; `false` se outro processo já enviou. */
async function claimInFirestore(key: string): Promise<boolean> {
  const db = getAdminFirestore();
  if (!db) return true;
  try {
    await db
      .collection('push_dispatch')
      .doc(key.replace(/[^A-Za-z0-9:_-]/g, '_').slice(0, 300))
      .create({ createdAtIso: new Date().toISOString() });
    return true;
  } catch {
    // `create` falha quando o documento já existe.
    return false;
  }
}

export async function notifyUsers(
  uids: readonly string[],
  notification: PushNotification,
  options: NotifyOptions = {},
): Promise<PushSendResult> {
  try {
    if (uids.length === 0) return EMPTY;
    const registry = options.registry ?? getDeviceRegistry();
    const send = options.send ?? sendExpoPush;
    const claim = options.claimDedupe ?? claimInFirestore;

    if (options.dedupeKey && !(await claim(options.dedupeKey))) return EMPTY;

    const owners = new Map<string, string>();
    for (const uid of new Set(uids)) {
      for (const device of await registry.list(uid)) {
        if (device.expoPushToken !== options.exceptToken) {
          owners.set(device.expoPushToken, uid);
        }
      }
    }
    const messages = buildPushMessages([...owners.keys()], notification);
    if (messages.length === 0) return EMPTY;

    const result = await send(messages);
    for (const token of result.invalidTokens) {
      const uid = owners.get(token);
      if (uid) await registry.unregister(uid, token).catch(() => undefined);
    }
    return result;
  } catch (error) {
    console.warn('Falha ao enviar push:', error instanceof Error ? error.message : 'erro');
    return EMPTY;
  }
}
