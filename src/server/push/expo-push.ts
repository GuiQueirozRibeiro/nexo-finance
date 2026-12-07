/**
 * Envio de push pela API da Expo (que entrega via APNs e FCM).
 *
 * - Só aceita tokens no formato `ExponentPushToken[...]` ou `ExpoPushToken[...]`.
 * - Envia em lotes de até 100 mensagens, o máximo da API.
 * - Devolve os tokens que a Expo marcou como `DeviceNotRegistered`, para o
 *   chamador apagar do cadastro.
 * - `EXPO_ACCESS_TOKEN` é opcional: só é exigido quando o projeto na Expo liga
 *   a opção "Enhanced Security for Push Notifications".
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH_SIZE = 100;
const TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/;

export interface PushNotification {
  readonly title: string;
  readonly body: string;
  /** Dados lidos pelo app ao tocar na notificação. Nunca colocar segredo aqui. */
  readonly data?: Readonly<Record<string, string>>;
}

export interface ExpoPushMessage {
  readonly to: string;
  readonly title: string;
  readonly body: string;
  readonly data: Readonly<Record<string, string>>;
  readonly sound: 'default';
  readonly priority: 'high';
  readonly channelId: string;
}

export interface PushSendResult {
  readonly sent: number;
  readonly failed: number;
  readonly invalidTokens: readonly string[];
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value.trim());
}

export function buildPushMessages(
  tokens: readonly string[],
  notification: PushNotification,
): ExpoPushMessage[] {
  const unique = [...new Set(tokens.filter(isExpoPushToken))];
  return unique.map((to) => ({
    to,
    title: notification.title,
    body: notification.body,
    data: notification.data ?? {},
    sound: 'default',
    priority: 'high',
    channelId: 'alertas',
  }));
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Lê a resposta da Expo e separa enviados, falhas e tokens que não existem mais. */
export function readPushTickets(
  messages: readonly ExpoPushMessage[],
  body: unknown,
): PushSendResult {
  const tickets =
    typeof body === 'object' && body !== null && Array.isArray((body as { data?: unknown }).data)
      ? ((body as { data: unknown[] }).data)
      : [];
  let sent = 0;
  let failed = 0;
  const invalidTokens: string[] = [];
  messages.forEach((message, index) => {
    const ticket = tickets[index] as
      | { status?: unknown; details?: { error?: unknown } }
      | undefined;
    if (ticket?.status === 'ok') {
      sent += 1;
      return;
    }
    failed += 1;
    if (ticket?.details?.error === 'DeviceNotRegistered') invalidTokens.push(message.to);
  });
  return { sent, failed, invalidTokens };
}

export async function sendExpoPush(
  messages: readonly ExpoPushMessage[],
  fetchImpl: FetchLike = fetch,
  accessToken: string | undefined = process.env.EXPO_ACCESS_TOKEN?.trim(),
): Promise<PushSendResult> {
  let sent = 0;
  let failed = 0;
  const invalidTokens: string[] = [];

  for (const batch of chunk(messages, BATCH_SIZE)) {
    try {
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        failed += batch.length;
        continue;
      }
      const result = readPushTickets(batch, await res.json().catch(() => null));
      sent += result.sent;
      failed += result.failed;
      invalidTokens.push(...result.invalidTokens);
    } catch {
      failed += batch.length;
    }
  }

  return { sent, failed, invalidTokens };
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Textos dos alertas. Sem nome de pagador nem chave PIX: a tela bloqueada mostra o push. */
export const PUSH_TEMPLATES = {
  pixReceived: (amountBrl: number): PushNotification => ({
    title: 'PIX recebido',
    body: `Entrou ${BRL.format(amountBrl)} na sua conta Nexo.`,
    data: { kind: 'PIX_IN' },
  }),
  pixSent: (amountBrl: number): PushNotification => ({
    title: 'PIX enviado',
    body: `Saída de ${BRL.format(amountBrl)} concluída.`,
    data: { kind: 'PIX_OUT' },
  }),
  pixFailed: (amountBrl: number): PushNotification => ({
    title: 'PIX não concluído',
    body: `A transferência de ${BRL.format(amountBrl)} falhou e o valor não saiu da conta.`,
    data: { kind: 'PIX_FAILED' },
  }),
  limitRaiseScheduled: (): PushNotification => ({
    title: 'Aumento de limite agendado',
    body: 'Seu limite PIX vai subir em 24 horas. Se não foi você, reduza o limite agora no app.',
    data: { kind: 'SECURITY' },
  }),
  /** Só a plataforma validada entra no texto: o nome enviado pelo app não. */
  newDevice: (platform: 'ios' | 'android'): PushNotification => ({
    title: 'Novo aparelho na sua conta',
    body: `Um ${platform === 'ios' ? 'iPhone' : 'celular Android'} passou a receber alertas da sua conta. Se não foi você, troque sua senha.`,
    data: { kind: 'SECURITY' },
  }),
} as const;
