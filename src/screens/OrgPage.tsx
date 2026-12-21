import { useEffect, useState } from 'preact/hooks';
import { sb, check } from '../lib/supabase';
import { dataVersion, fail, bump, segmentById, activeSegments, customFields } from '../lib/store';
import { cacheGet, cachePut } from '../lib/offline';
import { updateOrg } from '../lib/actions';
import type { Org, Interaction } from '../lib/types';
import { ORG_TYPES, COUNTRIES, LANGUAGES, lbl } from '../lib/labels';
import { fmtDate, normUrl } from '../lib/norm';
import { Icon, Avatar, Modal, Field, Select, ChipSelect, Spinner, Empty, Strength } from '../ui/kit';
import { BackBtn, SideCard, TimelineItem, NoteComposer, InteractionModal, TaskModal, AttachModal, commandeClaude } from './PersonPage';
import { CustomFieldsEditor, CustomFieldsView } from '../ui/CustomFields';

type Member = { id: string; person_id: string; job_title: string | null; is_decision_maker: boolean; ended_on: string | null; people: { full_name: string; link_strength: number | null; do_not_contact_at: string | null } | null };
type Data = { org: Org; members: Member[]; interactions: Interaction[]; attachments: { id: string; name: string; url: string }[]; offline?: boolean };

export function OrgPage({ id }: { id: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [modal, setModal] = useState<string | null>(null);

  async function load() {
    try {
      const [o, m, i, a] = await Promise.all([
        sb.from('organizations').select('*').eq('id', id).maybeSingle(),
        sb.from('person_org_links').select('id,person_id,job_title,is_decision_maker,ended_on, people(full_name,link_strength,do_not_contact_at)').eq('org_id', id).order('ended_on', { nullsFirst: true }),
        sb.from('interactions').select('*').eq('org_id', id).is('archived_at', null).order('occurred_at', { ascending: false }).limit(200),
        sb.from('attachments').select('id,name,url').eq('org_id', id).is('archived_at', null),
      ]);
      const org = check(o) as Org | null;
      if (!org) { setMissing(true); return; }
      const data = { org, members: check(m) as unknown as Member[], interactions: check(i) as Interaction[], attachments: check(a) as Data['attachments'] };
      setD(data);
      void cachePut('org:' + id, data);
    } catch (e) {
      const c = await cacheGet<Data>('org:' + id);
      if (c) setD({ ...c, offline: true }); else if (!navigator.onLine) setMissing(true); else fail(e);
    }
  }
  useEffect(() => { void load(); }, [id, dataVersion.value]);

  if (missing) return <><div class="topbar"><BackBtn /><h1>Organisation introuvable</h1></div><div class="content"><Empty icon="org" title="Cette organisation n’existe pas ou n’est pas disponible hors ligne." /></div></>;
  if (!d) return <><div class="topbar"><BackBtn /></div><div class="content"><Spinner /></div></>;
  const o = d.org;
  const save = async (v: Partial<Org>) => { try { await updateOrg(o.id, v); setModal(null); bump(); } catch (e) { fail(e); } };
  const current = d.members.filter(m => !m.ended_on);
  const past = d.members.filter(m => m.ended_on);

  return (
    <>
      <div class="topbar"><BackBtn /><h1 class="ellipsis">{o.name}</h1>{d.offline && <span class="chip warning">copie hors ligne</span>}</div>
      <div class="content">
        {o.archived_at && <div class="notice warning" style={{ marginBottom: '16px' }}><Icon name="archive" />Organisation archivée le {fmtDate(o.archived_at)}.</div>}
        <div class="record-head">
          <Avatar name={o.name} lg />
          <div class="grow">
            <h1>{o.name}</h1>
            <div class="sub">{[lbl(ORG_TYPES, o.type), o.sector, o.city, lbl(COUNTRIES, o.country)].filter(Boolean).join(' · ')}</div>
            <div class="chips mt-2">{o.segment_ids.map(s => segmentById.value.get(s)).filter(Boolean).map(s => <span key={s!.id} class="chip">{s!.name}</span>)}</div>
          </div>
        </div>
        <div class="quick-actions">
          {o.website && <a class="btn" href={normUrl(o.website)} target="_blank" rel="noopener noreferrer"><Icon name="globe" size={16} />Site</a>}
          <button class="btn primary" onClick={() => setModal('interaction')}><Icon name="chat" size={16} />Interaction</button>
          <button class="btn" onClick={() => setModal('task')}><Icon name="bell" size={16} />Relance</button>
          <button class="btn" onClick={() => commandeClaude(null, 'pre_qualification', {}, o.id)}><Icon name="sparkle" size={16} />Pré-qualification par Claude</button>
          <button class="btn ghost" onClick={() => save({ archived_at: o.archived_at ? null : new Date().toISOString() })}><Icon name="archive" size={16} />{o.archived_at ? 'Désarchiver' : 'Archiver'}</button>
        </div>
        <div class="record">
          <div class="col gap-4">
            <div class="card">
              <div class="card-h"><h3>Personnes</h3><span class="badge">{current.length}</span></div>
              {current.length === 0 ? <div class="card-b"><p class="muted small">Aucune personne liée. Lie une personne depuis sa fiche.</p></div> : (
                <ul class="list">{current.map(m => (
                  <li key={m.id}>
                    <Avatar name={m.people?.full_name ?? '?'} />
                    <a class="grow" href={'#/p/' + m.person_id}><div class="strong">{m.people?.full_name}</div><div class="small muted">{m.job_title ?? '—'}{m.is_decision_maker ? ' · décideur' : ''}</div></a>
                    {m.people?.do_not_contact_at && <span class="chip danger">opposition</span>}
                    <Strength value={m.people?.link_strength ?? null} />
                  </li>
                ))}</ul>
              )}
              {past.length > 0 && <div class="card-b small muted">Anciens : {past.map(m => <a key={m.id} href={'#/p/' + m.person_id}>{m.people?.full_name} </a>)}</div>}
            </div>
            <div class="card">
              <div class="card-h"><h3>Historique</h3></div>
              <div class="card-b">
                <NoteComposer orgId={o.id} />
                <ul class="timeline mt-3">{d.interactions.map(i => <TimelineItem key={i.id} i={i} />)}</ul>
              </div>
            </div>
          </div>
          <div class="record-side">
            <SideCard title="Informations" onEdit={() => setModal('edit')}>
              <dl class="kv">
                <dt>Type</dt><dd>{lbl(ORG_TYPES, o.type)}</dd>
                <dt>Secteur</dt><dd>{o.sector || '—'}</dd>
                <dt>Effectif</dt><dd>{o.headcount || '—'}</dd>
                <dt>Site</dt><dd>{o.website ? <a href={normUrl(o.website)} target="_blank" rel="noopener noreferrer">{o.website}</a> : '—'}</dd>
                <dt>SIREN</dt><dd>{o.siren || '—'}</dd>
                <dt>TVA / P.IVA</dt><dd>{o.vat_number || '—'}</dd>
                <dt>Langues du site</dt><dd>{o.site_languages.map(l => lbl(LANGUAGES, l)).join(', ') || '—'}</dd>
                <dt>Marchés export</dt><dd>{o.export_markets.join(', ') || '—'}</dd>
                <dt>Étiquettes</dt><dd>{o.tags.join(', ') || '—'}</dd>
              </dl>
            </SideCard>
            {customFields.value.some(f => f.object === 'organizations' && !f.archived_at) && (
              <SideCard title="Champs personnalisés" onEdit={() => setModal('custom')}><CustomFieldsView object="organizations" values={o.custom} /></SideCard>
            )}
            <SideCard title="Notes" onEdit={() => setModal('edit')}><p class="small" style={{ whiteSpace: 'pre-wrap' }}>{o.notes || <span class="muted">Aucune note.</span>}</p></SideCard>
            <SideCard title="Pièces" onEdit={() => setModal('attach')}>
              {d.attachments.length === 0 ? <p class="muted small">Aucune pièce.</p> : d.attachments.map(a => <div key={a.id} class="contact-line"><Icon name="note" size={15} /><a href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a></div>)}
            </SideCard>
          </div>
        </div>
      </div>
      {modal === 'edit' && <OrgEditModal o={o} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'custom' && <CustomFieldsEditor object="organizations" values={o.custom} onClose={() => setModal(null)} onSave={v => save({ custom: v })} />}
      {modal === 'interaction' && <InteractionModal orgId={o.id} onClose={() => setModal(null)} />}
      {modal === 'task' && <TaskModal orgId={o.id} name={o.name} onClose={() => setModal(null)} />}
      {modal === 'attach' && <AttachModal orgId={o.id} onClose={() => setModal(null)} />}
    </>
  );
}

function OrgEditModal({ o, onClose, onSave }: { o: Org; onClose: () => void; onSave: (v: Partial<Org>) => void }) {
  const [v, setV] = useState({
    name: o.name, type: o.type, country: o.country ?? '', city: o.city ?? '', website: o.website ?? '', sector: o.sector ?? '', headcount: o.headcount ?? '',
    siren: o.siren ?? '', vat_number: o.vat_number ?? '', site_languages: o.site_languages, export_markets: o.export_markets.join(', '),
    segment_ids: o.segment_ids, tags: o.tags.join(', '), notes: o.notes ?? '',
  });
  const set = (k: string, x: unknown) => setV(s => ({ ...s, [k]: x }));
  const t = (k: keyof typeof v) => (e: Event) => set(k, (e.target as HTMLInputElement).value);
  return (
    <Modal title="Organisation" wide onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" disabled={!v.name.trim()} onClick={() => onSave({
        ...v, name: v.name.trim(), country: v.country || null, city: v.city || null, website: v.website || null, sector: v.sector || null,
        headcount: v.headcount || null, siren: v.siren || null, vat_number: v.vat_number || null, notes: v.notes || null,
        export_markets: v.export_markets.split(',').map(s => s.trim()).filter(Boolean), tags: v.tags.split(',').map(s => s.trim()).filter(Boolean),
      })}>Enregistrer</button></>}>
      <div class="grid-2">
        <Field label="Nom"><input class="input" value={v.name} onInput={t('name')} /></Field>
        <Field label="Type"><Select value={v.type} options={ORG_TYPES} onChange={x => set('type', x)} /></Field>
        <Field label="Pays"><Select value={v.country} empty="—" options={COUNTRIES} onChange={x => set('country', x)} /></Field>
        <Field label="Ville"><input class="input" value={v.city} onInput={t('city')} /></Field>
        <Field label="Site"><input class="input" value={v.website} onInput={t('website')} /></Field>
        <Field label="Secteur"><input class="input" value={v.sector} onInput={t('sector')} /></Field>
        <Field label="Effectif"><input class="input" value={v.headcount} onInput={t('headcount')} /></Field>
        <Field label="SIREN"><input class="input" value={v.siren} onInput={t('siren')} /></Field>
        <Field label="TVA / P.IVA"><input class="input" value={v.vat_number} onInput={t('vat_number')} /></Field>
        <Field label="Marchés export (virgules)"><input class="input" value={v.export_markets} onInput={t('export_markets')} /></Field>
      </div>
      <div class="col"><span class="label">Langues du site</span><ChipSelect options={LANGUAGES} value={v.site_languages} onChange={x => set('site_languages', x)} /></div>
      <div class="col"><span class="label">Segments</span><ChipSelect options={activeSegments.value.filter(s => s.kind === 'static').map(s => [s.id, s.name] as [string, string])} value={v.segment_ids} onChange={x => set('segment_ids', x)} /></div>
      <Field label="Étiquettes (virgules)"><input class="input" value={v.tags} onInput={t('tags')} /></Field>
      <Field label="Notes"><textarea class="textarea" value={v.notes} onInput={t('notes')} /></Field>
    </Modal>
  );
}
