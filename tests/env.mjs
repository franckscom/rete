// Clés de la pile Supabase locale (valeurs de démonstration publiques du CLI, jamais celles du vrai projet).
import { execSync } from 'node:child_process';

export function localEnv() {
  const out = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const j = JSON.parse(out.slice(out.indexOf('{')));
  return { url: j.API_URL, anon: j.ANON_KEY, service: j.SERVICE_ROLE_KEY, db: j.DB_URL, mail: j.MAILPIT_URL || j.INBUCKET_URL };
}
