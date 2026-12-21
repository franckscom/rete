// Exports (JSON pour restaurer, Excel pour lire) et restauration.
import { sb, sbAs, check } from './supabase';
import { todayISO, uuid } from './norm';
import type { Col } from '../ui/columns';
import { LIFECYCLE, ROLES, FREQUENCY, LEGAL_BASES, CHANNELS, OUTCOMES, ORG_TYPES, lbl } from './labels';

export const BACKUP_TABLES = [
  'segments', 'custom_field_defs', 'saved_views', 'country_rules', 'import_batches', 'import_mappings', 'suppression_list',
  'organizations', 'people', 'person_org_links', 'person_links', 'interactions', 'tasks', 'attachments', 'commands',
] as const;

// Colonnes calculées par la base : non réinsérées à la restauration.
const COMPUTED: Record<string, string[]> = {
  people: ['full_name', 'name_norm', 'email_norms', 'phone_norms', 'primary_org_id', 'primary_org_name', 'primary_job_title',
    'last_interaction_at', 'next_task_due', 'next_task_title', 'search_text'],
  organizations: ['name_norm', 'search_text'],
};

export function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function fileDate() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`;
}

async function fetchAll(table: string, ws: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  const key = table === 'import_mappings' ? 'source_key' : 'id';
  for (let from = 0; ; from += 1000) {
    const r = await sb.from(table).select('*').eq('workspace_id', ws).order(key).range(from, from + 999);
    if (r.error) throw new Error(`${table} : ${r.error.message}`);
    out.push(...r.data);
    if (r.data.length < 1000) break;
  }
  return out;
}

export type Backup = { format: 'rete-sauvegarde'; version: 1; exported_at: string; workspace: { name: string; is_demo: boolean }; tables: Record<string, Record<string, unknown>[]> };

export async function buildBackup(ws: string, wsName: string, isDemo: boolean, onProgress?: (t: string) => void): Promise<Backup> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const t of BACKUP_TABLES) {
    onProgress?.(t);
    tables[t] = await fetchAll(t, ws);
  }
  return { format: 'rete-sauvegarde', version: 1, exported_at: new Date().toISOString(), workspace: { name: wsName, is_demo: isDemo }, tables };
}

export async function exportJson(ws: string, wsName: string, isDemo: boolean) {
  const b = await buildBackup(ws, wsName, isDemo);
  download(`sauvegarde_rete_${fileDate()}.json`, new Blob([JSON.stringify(b)], { type: 'application/json' }));
  localStorage.setItem('rete-last-backup-' + ws, new Date().toISOString());
  return b;
}

// ---- Excel ---------------------------------------------------------------------
type Cell = { value: string | number | null; fontWeight?: 'bold' } | null;

async function writeXlsx(sheets: { name: string; rows: (string | number | null)[][] }[], file: string) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = sheets.map(s => s.rows.map((r, i) => r.map(v => ({ value: v ?? null, ...(i === 0 ? { fontWeight: 'bold' } : {}) }) as Cell)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = await (writeXlsxFile as any)(data, { sheets: sheets.map(s => s.name), stickyRowsCount: 1 });
  if (blob instanceof Blob) download(file, blob);
  else await (writeXlsxFile as any)(data, { sheets: sheets.map(s => s.name), fileName: file });
}

export async function exportRowsXlsx<T>(rows: T[], cols: Col<T>[], base: string) {
  await writeXlsx([{ name: base, rows: [cols.map(c => c.label), ...rows.map(r => cols.map(c => c.text(r) || null))] }], `${base}_${fileDate()}.xlsx`);
}

export async function exportXlsx(b: Backup) {
  const seg = new Map(b.tables.segments.map(s => [s.id as string, s.name as string]));
  const people = new Map(b.tables.people.map(p => [p.id as string, p.full_name as string]));
  const orgs = new Map(b.tables.organizations.map(o => [o.id as string, o.name as string]));
  type Ct = { kind: string; value: string; label?: string };
  const cts = (p: Record<string, unknown>, k: string[]) => ((p.contacts as Ct[]) ?? []).filter(c => k.includes(c.kind)).map(c => c.value).join(', ');
  const sheets = [
    {
      name: 'Personnes',
      rows: [
        ['Prénom', 'Nom', 'Organisation', 'Fonction', 'E-mails', 'Téléphones', 'LinkedIn', 'Site', 'Pays', 'Ville', 'Langue', 'Registre',
          'Segments', 'Rôles', 'Étiquettes', 'Cycle de vie', 'Force du lien', 'Prise de nouvelles', 'Origine', 'Base légale e-mail',
          'Opposition', 'Dernière interaction', 'Notes', 'Archivée', 'Créée le'],
        ...b.tables.people.map(p => [
          p.first_name as string, p.last_name as string, p.primary_org_name as string, p.primary_job_title as string,
          cts(p, ['email']), cts(p, ['phone', 'whatsapp']), cts(p, ['linkedin']), cts(p, ['site']), p.country as string, p.city as string,
          p.contact_language as string, p.register as string, ((p.segment_ids as string[]) ?? []).map(s => seg.get(s)).join(', '),
          ((p.roles as string[]) ?? []).map(r => lbl(ROLES, r)).join(', '), ((p.tags as string[]) ?? []).join(', '),
          lbl(LIFECYCLE, p.lifecycle as string), (p.link_strength as number) ?? null, lbl(FREQUENCY, p.checkin_frequency as string),
          p.origin as string, lbl(LEGAL_BASES, (p.legal_bases as Record<string, { basis: string }>)?.email?.basis),
          p.do_not_contact_at ? String(p.do_not_contact_at).slice(0, 10) : null,
          p.last_interaction_at ? String(p.last_interaction_at).slice(0, 10) : null, p.notes as string,
          p.archived_at ? 'oui' : null, String(p.created_at).slice(0, 10),
        ]),
      ],
    },
    {
      name: 'Organisations',
      rows: [
        ['Nom', 'Type', 'Pays', 'Ville', 'Site', 'Secteur', 'Effectif', 'SIREN', 'TVA / P.IVA', 'Marchés export', 'Segments', 'Notes', 'Archivée'],
        ...b.tables.organizations.map(o => [o.name as string, lbl(ORG_TYPES, o.type as string), o.country as string, o.city as string,
          o.website as string, o.sector as string, o.headcount as string, o.siren as string, o.vat_number as string,
          ((o.export_markets as string[]) ?? []).join(', '), ((o.segment_ids as string[]) ?? []).map(s => seg.get(s)).join(', '),
          o.notes as string, o.archived_at ? 'oui' : null]),
      ],
    },
    {
      name: 'Interactions',
      rows: [
        ['Date', 'Personne', 'Organisation', 'Type', 'Canal', 'Sens', 'Résumé', 'Résultat'],
        ...b.tables.interactions.map(i => [String(i.occurred_at).slice(0, 16).replace('T', ' '), people.get(i.person_id as string) ?? null,
          orgs.get(i.org_id as string) ?? null, i.kind as string, lbl(CHANNELS, i.channel as string), i.direction as string,
          i.summary as string, lbl(OUTCOMES, i.outcome as string)]),
      ],
    },
    {
      name: 'Tâches',
      rows: [
        ['Échéance', 'Titre', 'Personne', 'Organisation', 'Faite le'],
        ...b.tables.tasks.map(t => [t.due_on as string, t.title as string, people.get(t.person_id as string) ?? null,
          orgs.get(t.org_id as string) ?? null, t.done_at ? String(t.done_at).slice(0, 10) : null]),
      ],
    },
    { name: 'Segments', rows: [['Groupe', 'Nom', 'Type', 'Fréquence par défaut'], ...b.tables.segments.map(s => [s.group_name as string, s.name as string, s.kind as string, lbl(FREQUENCY, s.default_frequency as string)])] },
  ];
  await writeXlsx(sheets, `rete_${fileDate()}.xlsx`);
}

// ---- Restauration ----------------------------------------------------------------
const FK_SINGLE = ['person_id', 'org_id', 'introduced_by', 'from_person', 'to_person', 'import_batch_id'];

/**
 * Restaure une sauvegarde dans un espace vide. Les identifiants sont renouvelés
 * (pas de collision avec un autre espace) et les liens recâblés.
 */
export async function restoreBackup(ws: string, b: Backup, onProgress?: (msg: string, pct: number) => void) {
  if (b.format !== 'rete-sauvegarde') throw new Error('Ce fichier n’est pas une sauvegarde Rete.');
  const empty = check(await sb.rpc('workspace_is_empty', { ws }));
  if (!empty) throw new Error('La restauration se fait dans un espace vide (ou dans la démo réinitialisée).');
  check(await sb.rpc('prepare_restore', { ws }));
  const map = new Map<string, string>();
  const nid = (old: unknown) => {
    if (typeof old !== 'string') return old;
    if (!map.has(old)) map.set(old, uuid());
    return map.get(old)!;
  };
  for (const t of BACKUP_TABLES) for (const r of b.tables[t] ?? []) if (r.id) nid(r.id);
  const c = sbAs('import');
  const order = [...BACKUP_TABLES];
  let done = 0;
  const totalRows = order.reduce((n, t) => n + (b.tables[t]?.length ?? 0), 0) || 1;
  for (const t of order) {
    const rows = (b.tables[t] ?? []).map(r => {
      const o: Record<string, unknown> = { ...r, workspace_id: ws };
      if (o.id) o.id = map.get(o.id as string);
      for (const k of FK_SINGLE) if (o[k]) o[k] = map.get(o[k] as string) ?? null;
      if (Array.isArray(o.segment_ids)) o.segment_ids = (o.segment_ids as string[]).map(s => map.get(s)).filter(Boolean);
      for (const k of COMPUTED[t] ?? []) delete o[k];
      delete o.created_by;
      if (t === 'saved_views' && o.filters && typeof o.filters === 'object') {
        const f = { ...(o.filters as Record<string, unknown>) };
        if (Array.isArray(f.segments)) f.segments = (f.segments as string[]).map(s => map.get(s) ?? s);
        if (typeof f.importBatch === 'string') f.importBatch = map.get(f.importBatch) ?? f.importBatch;
        o.filters = f;
      }
      if (t === 'segments' && o.filter && typeof o.filter === 'object') {
        const f = { ...(o.filter as Record<string, unknown>) };
        if (Array.isArray(f.segments)) f.segments = (f.segments as string[]).map(s => map.get(s) ?? s);
        o.filter = f;
      }
      return o;
    });
    // « introduced_by » peut viser une personne pas encore insérée : seconde passe.
    const deferred: { id: string; introduced_by: string }[] = [];
    if (t === 'people') for (const r of rows) if (r.introduced_by) { deferred.push({ id: r.id as string, introduced_by: r.introduced_by as string }); r.introduced_by = null; }
    for (let i = 0; i < rows.length; i += 500) {
      check(await c.from(t).insert(rows.slice(i, i + 500)));
      done += Math.min(500, rows.length - i);
      onProgress?.(t, Math.round((done / totalRows) * 100));
    }
    for (const d of deferred) check(await c.from('people').update({ introduced_by: d.introduced_by }).eq('id', d.id));
  }
  return { rows: done };
}

export function lastBackupDays(ws: string): number | null {
  const v = localStorage.getItem('rete-last-backup-' + ws);
  if (!v) return null;
  return Math.floor((Date.now() - new Date(v).getTime()) / 86400000);
}

export { todayISO };
