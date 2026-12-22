// Cache local (IndexedDB) des fiches récentes et file des écritures faites hors ligne.
import { openDB, type IDBPDatabase } from 'idb';
import { sb } from './supabase';
import { online, pendingWrites, bump, toast } from './store';

type Write = {
  id?: number;
  table: string;
  op: 'insert' | 'update' | 'rpc';
  values?: Record<string, unknown>;
  match?: string; // id de la ligne pour update
  fn?: string;
  args?: Record<string, unknown>;
  at: number;
};

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  if (!dbp) {
    dbp = openDB('rete', 1, {
      upgrade(d) {
        d.createObjectStore('records');
        d.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
      },
    });
  }
  return dbp;
}

const RECENT_MAX = 60;

export async function cachePut(key: string, value: unknown) {
  const d = await db();
  await d.put('records', value, key);
  const recent: string[] = (await d.get('records', '__recent')) ?? [];
  const next = [key, ...recent.filter(k => k !== key)];
  for (const old of next.slice(RECENT_MAX)) await d.delete('records', old);
  await d.put('records', next.slice(0, RECENT_MAX), '__recent');
}

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  return (await db()).get('records', key);
}

export async function recentKeys(): Promise<string[]> {
  return ((await (await db()).get('records', '__recent')) ?? []) as string[];
}

export async function clearCache() {
  const d = await db();
  await d.clear('records');
}

function isNetworkError(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|fetch failed|network/i.test(m);
}

async function run(w: Write) {
  if (w.op === 'insert') {
    const r = await sb.from(w.table).upsert(w.values!, { onConflict: 'id', ignoreDuplicates: true });
    if (r.error) throw new Error(r.error.message);
  } else if (w.op === 'update') {
    const r = await sb.from(w.table).update(w.values!).eq('id', w.match!);
    if (r.error) throw new Error(r.error.message);
  } else {
    const r = await sb.rpc(w.fn!, w.args);
    if (r.error) throw new Error(r.error.message);
  }
}

/**
 * Écriture tolérante au hors-ligne : exécutée tout de suite si possible,
 * sinon mise en file et rejouée au retour du réseau. Les insertions portent un id
 * généré par l'app, ce qui rend la relecture sans doublon.
 */
export async function write(w: Omit<Write, 'at'>): Promise<'done' | 'queued'> {
  const full = { ...w, at: Date.now() };
  if (navigator.onLine) {
    try {
      await run(full);
      bump();
      return 'done';
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }
  const d = await db();
  await d.add('outbox', full);
  pendingWrites.value = await d.count('outbox');
  return 'queued';
}

let flushing = false;
export async function flush() {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    const d = await db();
    const all: Write[] = await d.getAll('outbox');
    let n = 0;
    for (const w of all) {
      try {
        await run(w);
        await d.delete('outbox', w.id!);
        n++;
      } catch (e) {
        if (isNetworkError(e)) break;
        console.warn('Écriture en file rejetée', w, e);
        await d.delete('outbox', w.id!);
        toast('Une modification faite hors ligne a été refusée : ' + (e instanceof Error ? e.message : e), 'error');
      }
    }
    pendingWrites.value = await d.count('outbox');
    if (n) { toast(`${n} modification${n > 1 ? 's' : ''} hors ligne synchronisée${n > 1 ? 's' : ''}`, 'success'); bump(); }
  } finally {
    flushing = false;
  }
}

export function initOffline() {
  const update = () => {
    online.value = navigator.onLine;
    if (navigator.onLine) void flush();
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  void db().then(async d => { pendingWrites.value = await d.count('outbox'); update(); });
  setInterval(() => { if (navigator.onLine && pendingWrites.value) void flush(); }, 30000);
}
