import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Adresse et clé publique du projet (la clé « anon » est publique par conception ; jamais la clé service_role).
const URL = import.meta.env.VITE_SUPABASE_URL as string;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const configured = Boolean(URL && ANON);

function make(actor: 'user' | 'import' | 'demo'): SupabaseClient {
  return createClient(URL || 'http://localhost', ANON || 'missing', {
    auth: {
      persistSession: actor === 'user',
      autoRefreshToken: actor === 'user',
      detectSessionInUrl: actor === 'user',
      flowType: 'pkce',
      storageKey: 'rete-auth',
    },
    global: { headers: { 'x-rete-actor': actor } },
  });
}

/** Client principal (actions de l'utilisateur). */
export const sb = make('user');

const derived: Partial<Record<'import' | 'demo', SupabaseClient>> = {};
/** Client qui utilise la session de l'utilisateur mais signe ses écritures « import » ou « demo » dans le journal. */
export function sbAs(actor: 'import' | 'demo'): SupabaseClient {
  let c = derived[actor];
  if (!c) {
    c = createClient(URL || 'http://localhost', ANON || 'missing', {
      accessToken: async () => (await sb.auth.getSession()).data.session?.access_token ?? null,
      global: { headers: { 'x-rete-actor': actor } },
    });
    derived[actor] = c;
  }
  return c;
}

export function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
