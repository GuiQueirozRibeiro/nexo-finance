/**
 * Route Handler Next.js (/api/assistant/chat): assistente financeiro com Gemini.
 *
 * Fluxo:
 * 1. Valida o ID Token do Firebase (sessão anônima não usa o assistente).
 * 2. Lê os dados financeiros reais do usuário no Firestore.
 * 3. Chama o Gemini com streaming e com as funções determinísticas declaradas.
 * 4. Executa as funções pedidas pelo modelo e devolve o resultado a ele.
 * 5. Transmite a resposta em NDJSON (um evento JSON por linha).
 *
 * Eventos: { type: 'text', delta } | { type: 'tool', name } |
 *          { type: 'action', action } | { type: 'error', message } | { type: 'done' }
 *
 * Sem `GEMINI_API_KEY` a rota responde 503. Não existe resposta simulada.
 */

import { type Content, GoogleGenAI, type Part } from '@google/genai';
import { hasStringField, isPlainRecord } from '@/core';
import {
  ASSISTANT_TOOL_DECLARATIONS,
  type AssistantToolContext,
  runAssistantTool,
} from '@/server/assistant/assistant-tools';
import {
  buildSystemPrompt,
  getAssistantName,
} from '@/server/assistant/system-prompt';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { loadUserFinanceData } from '@/server/finance/user-snapshot';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DEFAULT_MODEL = 'gemini-3.6-flash';
const MAX_HISTORY_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 2000;
const MAX_TOOL_ROUNDS = 5;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const BCB_CDI_URL =
  'https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json';

interface ChatMessage {
  readonly role: 'user' | 'assistant';
  readonly text: string;
}

/**
 * Limite por usuário em memória. Em ambiente serverless cada instância tem o seu
 * contador, então isto contém abuso simples; o teto real de custo é a cota da chave.
 */
const recentRequests = new Map<string, number[]>();

function isRateLimited(uid: string, nowMs: number): boolean {
  const recent = (recentRequests.get(uid) ?? []).filter(
    (time) => nowMs - time < RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    recentRequests.set(uid, recent);
    return true;
  }
  recent.push(nowMs);
  recentRequests.set(uid, recent);
  return false;
}

function parseMessages(rawBody: unknown): readonly ChatMessage[] | null {
  if (!isPlainRecord(rawBody) || !Array.isArray(rawBody.messages)) {
    return null;
  }
  const messages: ChatMessage[] = [];
  for (const item of rawBody.messages.slice(-MAX_HISTORY_MESSAGES)) {
    if (!isPlainRecord(item) || !hasStringField(item, 'text')) continue;
    const text = item.text.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!text) continue;
    messages.push({ role: item.role === 'assistant' ? 'assistant' : 'user', text });
  }
  const last = messages[messages.length - 1];
  return last && last.role === 'user' ? messages : null;
}

async function fetchCdiAnnualPercent(): Promise<number | null> {
  try {
    const res = await fetch(BCB_CDI_URL, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const first: unknown = Array.isArray(body) ? body[0] : null;
    if (isPlainRecord(first) && hasStringField(first, 'valor')) {
      const value = Number(first.valor.replace(',', '.'));
      return Number.isFinite(value) && value > 0 ? value : null;
    }
    return null;
  } catch {
    return null;
  }
}

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

function firstNameOf(email: string | null): string | null {
  if (!email) return null;
  const local = email.split('@')[0] ?? '';
  const first = local.split(/[._-]/)[0] ?? '';
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : null;
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return jsonError(auth.error, auth.status);
  }
  const user = auth.user;
  if (user.isAnonymous) {
    return jsonError('Crie uma conta para usar o assistente.', 403);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return jsonError('Assistente ainda não configurado no servidor.', 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError('Payload inválido.', 400);
  }
  const messages = parseMessages(rawBody);
  if (!messages) {
    return jsonError('Envie a conversa com a última mensagem do usuário.', 400);
  }

  const now = new Date();
  if (isRateLimited(user.uid, now.getTime())) {
    return jsonError('Muitas mensagens em pouco tempo. Aguarde alguns minutos.', 429);
  }

  const snapshot = await loadUserFinanceData(user);
  if (!snapshot.ok) {
    return jsonError(snapshot.error, snapshot.status);
  }

  const toolContext: AssistantToolContext = {
    data: snapshot.data,
    now,
    fetchCdiAnnualPercent,
  };

  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const systemInstruction = buildSystemPrompt({
    assistantName: getAssistantName(),
    userFirstName: firstNameOf(user.email),
    todayIso: now.toISOString().slice(0, 10),
  });

  const contents: Content[] = messages.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.text }],
  }));

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>): void => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
          const response = await ai.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction,
              temperature: 0.3,
              maxOutputTokens: 2048,
              tools: [
                {
                  functionDeclarations: ASSISTANT_TOOL_DECLARATIONS.map(
                    (declaration) => ({ ...declaration }),
                  ),
                },
              ],
            },
          });

          // As partes do modelo são guardadas como vieram (incluindo a assinatura
          // de raciocínio) porque precisam voltar intactas na rodada seguinte.
          const modelParts: Part[] = [];
          for await (const chunk of response) {
            for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
              modelParts.push(part);
              if (typeof part.text === 'string' && part.text && part.thought !== true) {
                send({ type: 'text', delta: part.text });
              }
            }
          }

          const callParts = modelParts.filter((part) => part.functionCall);
          if (callParts.length === 0) {
            break;
          }

          contents.push({ role: 'model', parts: modelParts });

          const responseParts: Part[] = [];
          for (const part of callParts) {
            const call = part.functionCall;
            const name = call?.name ?? '';
            send({ type: 'tool', name });
            const outcome = await runAssistantTool(name, call?.args, toolContext);
            if (outcome.action) {
              send({ type: 'action', action: outcome.action });
            }
            responseParts.push({
              functionResponse: {
                id: call?.id,
                name,
                response: outcome.result,
              },
            });
          }
          contents.push({ role: 'user', parts: responseParts });
        }
        send({ type: 'done' });
      } catch (error) {
        console.error('Falha no assistente:', error);
        send({
          type: 'error',
          message: 'O assistente não conseguiu responder agora. Tente novamente.',
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}
