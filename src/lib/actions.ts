// Écritures courantes, toutes tolérantes au hors-ligne.
import { write, cacheGet, cachePut } from './offline';
import { sb, check } from './supabase';
import { uuid, todayISO } from './norm';
import { wsId, toast } from './store';
import type { Person } from './types';

export async function createPerson(values: Partial<Person>): Promise<string> {
  const id = uuid();
  const row = { id, workspace_id: wsId(), ...values };
  const r = await write({ table: 'people', op: 'insert', values: row });
  if (r === 'queued') {
    await cachePut('person:' + id, { person: { ...emptyPerson(), ...row, full_name: `${values.first_name ?? ''} ${values.last_name ?? ''}`.trim() }, interactions: [], tasks: [], links: [], plinks: [], attachments: [], queued: true });
    toast('Hors ligne : contact enregistré sur l’appareil, synchronisé au retour du réseau');
  }
  return id;
}

export async function updatePerson(id: string, values: Partial<Person>) {
  const r = await write({ table: 'people', op: 'update', match: id, values });
  if (r === 'queued') {
    const c = await cacheGet<{ person: Person }>('person:' + id);
    if (c) await cachePut('person:' + id, { ...c, person: { ...c.person, ...values } });
    toast('Hors ligne : modification enregistrée, synchronisée au retour du réseau');
  }
}

export async function updateOrg(id: string, values: Record<string, unknown>) {
  await write({ table: 'organizations', op: 'update', match: id, values });
}

export async function addInteraction(v: {
  person_id?: string | null; org_id?: string | null; kind?: string; channel?: string | null; direction?: string | null;
  summary?: string | null; outcome?: string | null; occurred_at?: string; template?: string | null;
}) {
  const row = { id: uuid(), workspace_id: wsId(), occurred_at: new Date().toISOString(), kind: 'interaction', ...v };
  const r = await write({ table: 'interactions', op: 'insert', values: row });
  if (r === 'queued' && v.person_id) {
    const c = await cacheGet<{ interactions: unknown[] }>('person:' + v.person_id);
    if (c) await cachePut('person:' + v.person_id, { ...c, interactions: [row, ...c.interactions] });
  }
  return row.id;
}

export async function addTask(v: { title: string; due_on: string; person_id?: string | null; org_id?: string | null; kind?: string; notes?: string | null }) {
  const row = { id: uuid(), workspace_id: wsId(), kind: 'relance', ...v };
  const r = await write({ table: 'tasks', op: 'insert', values: row });
  if (r === 'queued' && v.person_id) {
    const c = await cacheGet<{ tasks: unknown[] }>('person:' + v.person_id);
    if (c) await cachePut('person:' + v.person_id, { ...c, tasks: [...c.tasks, row] });
  }
  return row.id;
}

export async function setTaskDone(id: string, done: boolean) {
  await write({ table: 'tasks', op: 'update', match: id, values: { done_at: done ? new Date().toISOString() : null } });
}

export async function snoozeTask(id: string, days: number) {
  await write({ table: 'tasks', op: 'update', match: id, values: { due_on: todayISO(days) } });
}

/** Prise de nouvelles faite : on enregistre l'interaction, ce qui repousse l'échéance. */
export async function checkinDone(personId: string, summary = 'Prise de nouvelles') {
  await addInteraction({ person_id: personId, channel: 'autre', direction: 'sortant', summary });
}

export async function snoozeCheckin(personId: string, days: number) {
  await updatePerson(personId, { checkin_snoozed_until: todayISO(days) });
}

export async function findOrCreateOrg(name: string): Promise<string> {
  const ws = wsId();
  const { normText } = await import('./norm');
  const existing = check(await sb.from('organizations').select('id').eq('workspace_id', ws).eq('name_norm', normText(name)).is('archived_at', null).limit(1));
  if (existing.length) return existing[0].id as string;
  const id = uuid();
  await write({ table: 'organizations', op: 'insert', values: { id, workspace_id: ws, name: name.trim() } });
  return id;
}

export async function linkPersonOrg(personId: string, orgId: string, job_title?: string | null, is_decision_maker = false) {
  await write({ table: 'person_org_links', op: 'insert', values: { id: uuid(), workspace_id: wsId(), person_id: personId, org_id: orgId, job_title: job_title || null, is_decision_maker, started_on: todayISO() } });
}

export function emptyPerson(): Person {
  return {
    id: '', workspace_id: '', first_name: '', last_name: '', photo_url: null, languages: [], contact_language: null, register: null,
    country: null, city: null, timezone: null, contacts: [], origin: null, met_on: null, introduced_by: null, link_strength: null,
    checkin_frequency: 'none', checkin_manual: false, checkin_snoozed_until: null, segment_ids: [], roles: [], tags: [],
    lifecycle: 'a_qualifier', lifecycle_resume_on: null, legal_bases: {}, do_not_contact_at: null, do_not_contact_reason: null,
    erased_at: null, notes: null, custom: {}, full_name: '', primary_org_id: null, primary_org_name: null, primary_job_title: null,
    last_interaction_at: null, next_task_due: null, next_task_title: null, import_batch_id: null, created_via: 'manuel',
    archived_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
}
