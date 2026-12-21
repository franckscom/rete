import { signal, computed } from '@preact/signals';
import type { Session } from '@supabase/supabase-js';
import { sb, check } from './supabase';
import type { CustomField, SavedView, Segment, Workspace } from './types';

export const session = signal<Session | null>(null);
export const authReady = signal(false);
export const workspaces = signal<Workspace[]>([]);
export const currentWsId = signal<string | null>(localStorage.getItem('rete-ws'));
export const segments = signal<Segment[]>([]);
export const customFields = signal<CustomField[]>([]);
export const views = signal<SavedView[]>([]);
export const online = signal(navigator.onLine);
export const pendingWrites = signal(0);
export const dataVersion = signal(0); // incrémenté après chaque écriture pour rafraîchir les écrans

export const currentWs = computed(() => workspaces.value.find(w => w.id === currentWsId.value) ?? null);
export const isDemo = computed(() => Boolean(currentWs.value?.is_demo));
export const wsId = () => {
  const id = currentWsId.value;
  if (!id) throw new Error('Aucun espace de travail');
  return id;
};
export const segmentById = computed(() => new Map(segments.value.map(s => [s.id, s])));
export const activeSegments = computed(() => segments.value.filter(s => !s.archived_at).sort((a, b) => a.position - b.position));

export function bump() { dataVersion.value++; }

// ---- Thème ---------------------------------------------------------------
export type ThemePref = 'auto' | 'light' | 'dark';
export const themePref = signal<ThemePref>((localStorage.getItem('rete-theme') as ThemePref) || 'auto');
const mq = window.matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const t = themePref.value === 'auto' ? (mq.matches ? 'dark' : 'light') : themePref.value;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#12110f' : '#fbfaf8');
}
mq.addEventListener('change', applyTheme);
export function setTheme(t: ThemePref) {
  themePref.value = t;
  localStorage.setItem('rete-theme', t);
  applyTheme();
}

// ---- Notifications ---------------------------------------------------------
export type Toast = { id: number; text: string; kind: 'info' | 'error' | 'success'; action?: { label: string; run: () => void } };
export const toasts = signal<Toast[]>([]);
let tid = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = ++tid;
  toasts.value = [...toasts.value, { id, text, kind, action }];
  setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id); }, kind === 'error' ? 7000 : 4000);
}
export function fail(e: unknown) {
  console.warn(e);
  toast(e instanceof Error ? e.message : String(e), 'error');
}

// ---- Chargement de l'espace -----------------------------------------------
export async function loadWorkspaces() {
  const ws = check(await sb.rpc('bootstrap')) as Workspace[];
  workspaces.value = ws;
  if (!ws.some(w => w.id === currentWsId.value)) selectWs(ws.find(w => !w.is_demo)?.id ?? ws[0]?.id ?? null, false);
  try { localStorage.setItem('rete-workspaces', JSON.stringify(ws)); } catch { /* plein */ }
}

export function selectWs(id: string | null, reload = true) {
  currentWsId.value = id;
  if (id) localStorage.setItem('rete-ws', id);
  if (reload) void loadWorkspaceMeta();
}

export async function loadWorkspaceMeta() {
  const ws = currentWsId.value;
  if (!ws) return;
  try {
    const [s, c, v] = await Promise.all([
      sb.from('segments').select('*').eq('workspace_id', ws).order('position'),
      sb.from('custom_field_defs').select('*').eq('workspace_id', ws).order('position'),
      sb.from('saved_views').select('*').eq('workspace_id', ws).order('position'),
    ]);
    segments.value = check(s) as Segment[];
    customFields.value = check(c) as CustomField[];
    views.value = check(v) as SavedView[];
    localStorage.setItem('rete-meta-' + ws, JSON.stringify({ s: segments.value, c: customFields.value, v: views.value }));
  } catch (e) {
    const cached = localStorage.getItem('rete-meta-' + ws);
    if (cached) {
      const j = JSON.parse(cached);
      segments.value = j.s; customFields.value = j.c; views.value = j.v;
    } else throw e;
  }
  bump();
}

export function restoreCachedWorkspaces() {
  const raw = localStorage.getItem('rete-workspaces');
  if (raw) workspaces.value = JSON.parse(raw);
}
