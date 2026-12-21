import type { ComponentChildren } from 'preact';
import type { Person, Org, CustomField } from '../lib/types';
import { LIFECYCLE, ROLES, FREQUENCY, LANGUAGES, COUNTRIES, REGISTER, LEGAL_BASES, ORG_TYPES, lbl } from '../lib/labels';
import { fmtDate, relDays, prettyPhone } from '../lib/norm';
import { segmentById } from '../lib/store';
import { Strength } from './kit';

export type Col<T> = { key: string; label: string; sort?: string; render: (r: T) => ComponentChildren; text: (r: T) => string };

const segNames = (ids: string[]) => ids.map(id => segmentById.value.get(id)?.name).filter(Boolean) as string[];
const firstOf = (p: Person, kinds: string[]) => p.contacts?.find(c => kinds.includes(c.kind))?.value ?? '';

function customCol<T extends { custom: Record<string, unknown> }>(f: CustomField): Col<T> {
  const val = (r: T) => {
    const v = r.custom?.[f.key];
    if (v === undefined || v === null || v === '') return '';
    if (f.type === 'checkbox') return v ? 'Oui' : 'Non';
    if (f.type === 'date') return fmtDate(String(v));
    return String(v);
  };
  return { key: 'cf:' + f.key, label: f.label, sort: `custom->>${f.key}`, render: val, text: val };
}

export function peopleColumns(custom: CustomField[]): Col<Person>[] {
  const cols: Col<Person>[] = [
    { key: 'full_name', label: 'Nom', sort: 'name_norm', render: p => p.full_name || '(sans nom)', text: p => p.full_name },
    { key: 'primary_org_name', label: 'Organisation', sort: 'primary_org_name', render: p => p.primary_org_name, text: p => p.primary_org_name ?? '' },
    { key: 'primary_job_title', label: 'Fonction', sort: 'primary_job_title', render: p => p.primary_job_title, text: p => p.primary_job_title ?? '' },
    { key: 'email', label: 'E-mail', render: p => firstOf(p, ['email']), text: p => firstOf(p, ['email']) },
    { key: 'phone', label: 'Téléphone', render: p => prettyPhone(firstOf(p, ['phone', 'whatsapp'])), text: p => firstOf(p, ['phone', 'whatsapp']) },
    {
      key: 'segments', label: 'Segments',
      render: p => <span class="chips" style={{ flexWrap: 'nowrap' }}>{segNames(p.segment_ids).slice(0, 2).map(n => <span class="chip" key={n}>{n}</span>)}{p.segment_ids.length > 2 && <span class="chip">+{p.segment_ids.length - 2}</span>}</span>,
      text: p => segNames(p.segment_ids).join(', '),
    },
    { key: 'country', label: 'Pays', sort: 'country', render: p => lbl(COUNTRIES, p.country), text: p => lbl(COUNTRIES, p.country) },
    { key: 'city', label: 'Ville', sort: 'city', render: p => p.city, text: p => p.city ?? '' },
    { key: 'contact_language', label: 'Langue', sort: 'contact_language', render: p => lbl(LANGUAGES, p.contact_language), text: p => lbl(LANGUAGES, p.contact_language) },
    { key: 'register', label: 'Registre', sort: 'register', render: p => lbl(REGISTER, p.register), text: p => lbl(REGISTER, p.register) },
    { key: 'roles', label: 'Rôle', render: p => p.roles.map(r => lbl(ROLES, r)).join(', '), text: p => p.roles.map(r => lbl(ROLES, r)).join(', ') },
    { key: 'tags', label: 'Étiquettes', render: p => p.tags.join(', '), text: p => p.tags.join(', ') },
    {
      key: 'lifecycle', label: 'Cycle de vie', sort: 'lifecycle',
      render: p => <span class={'chip lc-' + p.lifecycle}>{lbl(LIFECYCLE, p.lifecycle)}</span>, text: p => lbl(LIFECYCLE, p.lifecycle),
    },
    { key: 'link_strength', label: 'Lien', sort: 'link_strength', render: p => <Strength value={p.link_strength} />, text: p => String(p.link_strength ?? '') },
    { key: 'checkin_frequency', label: 'Nouvelles', sort: 'checkin_frequency', render: p => lbl(FREQUENCY, p.checkin_frequency), text: p => lbl(FREQUENCY, p.checkin_frequency) },
    { key: 'last_interaction_at', label: 'Dernier échange', sort: 'last_interaction_at', render: p => relDays(p.last_interaction_at), text: p => p.last_interaction_at?.slice(0, 10) ?? '' },
    { key: 'next_task_due', label: 'Prochaine action', sort: 'next_task_due', render: p => p.next_task_due ? `${fmtDate(p.next_task_due)} · ${p.next_task_title ?? ''}` : '', text: p => p.next_task_due ?? '' },
    { key: 'legal_basis', label: 'Base légale (e-mail)', render: p => lbl(LEGAL_BASES, p.legal_bases?.email?.basis) || '—', text: p => lbl(LEGAL_BASES, p.legal_bases?.email?.basis) },
    { key: 'dnc', label: 'Opposition', render: p => p.do_not_contact_at ? <span class="chip danger">Ne plus contacter</span> : '', text: p => p.do_not_contact_at ? 'oui' : '' },
    { key: 'created_at', label: 'Créé le', sort: 'created_at', render: p => fmtDate(p.created_at), text: p => p.created_at.slice(0, 10) },
  ];
  return [...cols, ...custom.filter(f => f.object === 'people' && !f.archived_at).map(f => customCol<Person>(f))];
}

export function orgColumns(custom: CustomField[]): Col<Org>[] {
  const cols: Col<Org>[] = [
    { key: 'name', label: 'Nom', sort: 'name_norm', render: o => o.name, text: o => o.name },
    { key: 'type', label: 'Type', sort: 'type', render: o => lbl(ORG_TYPES, o.type), text: o => lbl(ORG_TYPES, o.type) },
    { key: 'country', label: 'Pays', sort: 'country', render: o => lbl(COUNTRIES, o.country), text: o => lbl(COUNTRIES, o.country) },
    { key: 'city', label: 'Ville', sort: 'city', render: o => o.city, text: o => o.city ?? '' },
    { key: 'sector', label: 'Secteur', sort: 'sector', render: o => o.sector, text: o => o.sector ?? '' },
    { key: 'headcount', label: 'Effectif', render: o => o.headcount, text: o => o.headcount ?? '' },
    { key: 'website', label: 'Site', render: o => o.website, text: o => o.website ?? '' },
    { key: 'segments', label: 'Segments', render: o => segNames(o.segment_ids).join(', '), text: o => segNames(o.segment_ids).join(', ') },
    { key: 'export_markets', label: 'Marchés export', render: o => o.export_markets.join(', '), text: o => o.export_markets.join(', ') },
    { key: 'tags', label: 'Étiquettes', render: o => o.tags.join(', '), text: o => o.tags.join(', ') },
    { key: 'created_at', label: 'Créée le', sort: 'created_at', render: o => fmtDate(o.created_at), text: o => o.created_at.slice(0, 10) },
  ];
  return [...cols, ...custom.filter(f => f.object === 'organizations' && !f.archived_at).map(f => customCol<Org>(f))];
}
