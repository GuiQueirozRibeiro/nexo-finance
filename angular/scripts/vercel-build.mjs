// Build do console na Vercel. Lê as mesmas variáveis NEXT_PUBLIC_FIREBASE_* do
// portal e injeta no bundle via `--define`, sem gravar nada no repositório.
// Sem as variáveis, o console sai só com o Modo Demonstração.
import { spawnSync } from 'node:child_process';

const env = process.env;
const config = {
  apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  appId: env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
};
const args = ['ng', 'build', '--configuration', 'production'];
if (config.apiKey && config.projectId) {
  args.push('--define', `NEXO_FIREBASE_CONFIG=${JSON.stringify(config)}`);
  console.log('Firebase Auth habilitado no console.');
} else {
  console.log('Variáveis do Firebase ausentes: console só com Modo Demonstração.');
}
const result = spawnSync('npx', args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
