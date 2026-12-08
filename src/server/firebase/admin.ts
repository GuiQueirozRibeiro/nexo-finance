/**
 * Firebase Admin SDK no servidor, ligado só quando há service account.
 *
 * `FIREBASE_SERVICE_ACCOUNT_KEY` guarda o JSON da service account, minificado
 * numa linha. Sem ela (ambiente local, testes, preview), `getAdminFirestore`
 * devolve `null` e cada chamador usa o próprio caminho alternativo. Isso impede
 * que a falta da chave quebre o build ou os testes.
 *
 * O JSON nunca é registrado em log. Em caso de chave malformada, o erro diz
 * apenas que a chave é inválida.
 */

import { type App, cert, getApps, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';

const ADMIN_APP_NAME = 'nexo-admin';

export interface ServiceAccountCredentials {
  readonly projectId: string;
  readonly clientEmail: string;
  readonly privateKey: string;
}

/** Lê e valida o JSON. Devolve `null` se ausente ou malformado. */
export function parseServiceAccount(
  raw: string | undefined,
): ServiceAccountCredentials | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    const projectId = record.project_id;
    const clientEmail = record.client_email;
    const privateKey = record.private_key;
    if (
      typeof projectId !== 'string' ||
      typeof clientEmail !== 'string' ||
      typeof privateKey !== 'string' ||
      !privateKey.includes('PRIVATE KEY')
    ) {
      return null;
    }
    // Algumas plataformas guardam as quebras de linha da chave como "\n" literal.
    return { projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, '\n') };
  } catch {
    return null;
  }
}

let cachedApp: App | null | undefined;
let warnedInvalidKey = false;

function getAdminApp(): App | null {
  if (cachedApp !== undefined) return cachedApp;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const credentials = parseServiceAccount(raw);
  if (!credentials) {
    if (raw && !warnedInvalidKey) {
      warnedInvalidKey = true;
      console.error('[firebase-admin] FIREBASE_SERVICE_ACCOUNT_KEY inválida; Admin SDK desligado.');
    }
    cachedApp = null;
    return null;
  }

  const existing = getApps().find((app) => app.name === ADMIN_APP_NAME);
  cachedApp =
    existing ??
    initializeApp(
      {
        credential: cert({
          projectId: credentials.projectId,
          clientEmail: credentials.clientEmail,
          privateKey: credentials.privateKey,
        }),
        projectId: credentials.projectId,
      },
      ADMIN_APP_NAME,
    );
  return cachedApp;
}

/** Firestore com privilégio de servidor, ou `null` sem service account. */
export function getAdminFirestore(): Firestore | null {
  const app = getAdminApp();
  return app ? getFirestore(app) : null;
}

/** Firebase Auth com privilégio de servidor, ou `null` sem service account. */
export function getAdminAuth(): Auth | null {
  const app = getAdminApp();
  return app ? getAuth(app) : null;
}

export function isAdminConfigured(): boolean {
  return getAdminApp() !== null;
}
