import { sb } from './supabase';
import { normText, todayISO } from './norm';
import type { Filters, Segment } from './types';
import { segmentById } from './store';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Q = any;

function escLike(s: string) {
  return s.replace(/[\\%_]/g, m => '\\' + m);
}

/** Ajoute la recherche (chaque mot doit apparaître, accents ignorés). */
export function applySearch(q: Q, text: string): Q {
  for (const tok of normText(text).split(' ').filter(Boolean).slice(0, 6)) {
    q = q.ilike('search_text', `%${escLike(tok)}%`);
  }
  return q;
}

/** Les segments dynamiques sont des filtres enregistrés : on les fusionne. */
export function expandFilters(f: Filters): { filters: Filters; staticSegs: string[] } {
  const out: Filters = { ...f };
  const staticSegs: string[] = [];
  for (const id of f.segments ?? []) {
    const s: Segment | undefined = segmentById.value.get(id);
    if (s?.kind === 'dynamic' && s.filter) {
      const sf = s.filter;
      for (const k of Object.keys(sf) as (keyof Filters)[]) {
        if (k === 'segments') staticSegs.push(...(sf.segments ?? []));
        else if (out[k] === undefined || (Array.isArray(out[k]) && !(out[k] as unknown[]).length)) (out as any)[k] = sf[k];
      }
    } else staticSegs.push(id);
  }
  delete out.segments;
  return { filters: out, staticSegs };
}

export function applyPeopleFilters(q: Q, f: Filters): Q {
  const { filters, staticSegs } = expandFilters(f);
  if (staticSegs.length) q = q.overlaps('segment_ids', staticSegs);
  if (filters.countries?.length) q = q.in('country', filters.countries);
  if (filters.languages?.length) q = q.in('contact_language', filters.languages);
  if (filters.roles?.length) q = q.overlaps('roles', filters.roles);
  if (filters.tags?.length) q = q.overlaps('tags', filters.tags);
  if (filters.lifecycles?.length) q = q.in('lifecycle', filters.lifecycles);
  if (filters.strengthMin) q = q.gte('link_strength', filters.strengthMin);
  if (filters.legalBases?.length) {
    const withUnknown = filters.legalBases.includes('a_determiner');
    const known = filters.legalBases.filter(b => b !== 'a_determiner');
    if (withUnknown && known.length) q = q.or(`legal_bases->email->>basis.in.(${[...known, 'a_determiner'].join(',')}),legal_bases->email->>basis.is.null`);
    else if (withUnknown) q = q.or('legal_bases->email->>basis.eq.a_determiner,legal_bases->email->>basis.is.null');
    else q = q.in('legal_bases->email->>basis', known);
  }
  switch (filters.lastInteraction) {
    case 'never': q = q.is('last_interaction_at', null); break;
    case 'lt30': q = q.gte('last_interaction_at', todayISO(-30)); break;
    case 'lt90': q = q.gte('last_interaction_at', todayISO(-90)); break;
    case 'gt90': q = q.lt('last_interaction_at', todayISO(-90)); break;
    case 'gt365': q = q.lt('last_interaction_at', todayISO(-365)); break;
    case 'gt1095': q = q.or(`last_interaction_at.lt.${todayISO(-1095)},and(last_interaction_at.is.null,created_at.lt.${todayISO(-1095)})`); break;
  }
  if (filters.dnc === 'hide') q = q.is('do_not_contact_at', null);
  if (filters.dnc === 'only') q = q.not('do_not_contact_at', 'is', null);
  if (filters.importBatch) q = q.eq('import_batch_id', filters.importBatch);
  q = filters.archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  return q;
}

export function applyOrgFilters(q: Q, f: Filters): Q {
  const { filters, staticSegs } = expandFilters(f);
  if (staticSegs.length) q = q.overlaps('segment_ids', staticSegs);
  if (filters.countries?.length) q = q.in('country', filters.countries);
  if (filters.types?.length) q = q.in('type', filters.types);
  if (filters.tags?.length) q = q.overlaps('tags', filters.tags);
  if (filters.importBatch) q = q.eq('import_batch_id', filters.importBatch);
  q = filters.archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  return q;
}

export const PEOPLE_LIST_COLS =
  'id,first_name,last_name,full_name,primary_org_id,primary_org_name,primary_job_title,contacts,segment_ids,country,city,' +
  'contact_language,register,roles,tags,lifecycle,link_strength,checkin_frequency,last_interaction_at,next_task_due,' +
  'next_task_title,legal_bases,do_not_contact_at,custom,created_at,updated_at,archived_at,erased_at';

export function peopleQuery(ws: string, f: Filters, search: string, select = PEOPLE_LIST_COLS, count = true): Q {
  let q = sb.from('people').select(select, count ? { count: 'exact' } : undefined).eq('workspace_id', ws);
  q = applyPeopleFilters(q, f);
  if (search.trim()) q = applySearch(q, search);
  return q;
}

export function orgQuery(ws: string, f: Filters, search: string, select = '*', count = true): Q {
  let q = sb.from('organizations').select(select, count ? { count: 'exact' } : undefined).eq('workspace_id', ws);
  q = applyOrgFilters(q, f);
  if (search.trim()) q = applySearch(q, search);
  return q;
}

/** Tous les identifiants correspondant à un filtre (actions en lot), par pages de 1 000. */
export async function allIds(table: 'people' | 'organizations', ws: string, f: Filters, search: string): Promise<string[]> {
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const q = (table === 'people' ? peopleQuery(ws, f, search, 'id', false) : orgQuery(ws, f, search, 'id', false))
      .order('id').range(from, from + 999);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    ids.push(...data.map((r: { id: string }) => r.id));
    if (data.length < 1000) break;
  }
  return ids;
}

export function countActiveFilters(f: Filters): number {
  let n = 0;
  for (const [k, v] of Object.entries(f)) {
    if (k === 'archived') { if (v) n++; continue; }
    if (Array.isArray(v) ? v.length : v) n++;
  }
  return n;
}
