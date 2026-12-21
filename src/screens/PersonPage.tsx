import { useEffect, useState } from 'preact/hooks';
import { sb, check } from '../lib/supabase';
import { wsId, dataVersion, fail, toast, bump, activeSegments, segmentById, customFields, isDemo } from '../lib/store';
import { cacheGet, cachePut } from '../lib/offline';
import {
  updatePerson, addInteraction, addTask, setTaskDone, findOrCreateOrg, linkPersonOrg,
} from '../lib/actions';
import type { Person, Interaction, Task, ContactItem, LegalBasis } from '../lib/types';
import {
  LIFECYCLE, ROLES, FREQUENCY, LANGUAGES, COUNTRIES, REGISTER, CHANNELS, OUTCOMES, LEGAL_BASES, LINK_NATURES,
  CONTACT_KINDS, COUNTRY_LANG, COUNTRY_TZ, COMMAND_TYPES, lbl,
} from '../lib/labels';
import { fmtDate, relDays, todayISO, prettyPhone, normPhone, normUrl, isEmail, uuid, normEmail } from '../lib/norm';
import { go } from '../lib/router';
import { download } from '../lib/exporter';
import { Icon, Avatar, Strength, Modal, ChipSelect, Select, Field, Spinner, Empty, Menu, confirmTwice } from '../ui/kit';
import { PersonPicker, OrgPicker } from '../ui/pickers';
import { DictationButton } from '../ui/Dictation';
import { CustomFieldsEditor, CustomFieldsView } from '../ui/CustomFields';

type OrgLink = { id: string; org_id: string; job_title: string | null; is_decision_maker: boolean; started_on: string | null; ended_on: string | null; organizations: { name: string } | null };
type PLink = { id: string; from_person: string; to_person: string; nature: string; other: { id: string; full_name: string } | null; dir: 'from' | 'to' };
type Attach = { id: string; name: string; url: string };
type Cmd = { id: string; type: string; status: string; result: unknown; updated_at: string };
type Data = { person: Person; interactions: Interaction[]; tasks: Task[]; links: OrgLink[]; plinks: PLink[]; attachments: Attach[]; commands?: Cmd[]; introducer?: string | null; offline?: boolean };

export function PersonPage({ id }: { id: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [modal, setModal] = useState<string | null>(null);

  async function load() {
    try {
      const [p, i, t, l, a, b, x, c] = await Promise.all([
        sb.from('people').select('*').eq('id', id).maybeSingle(),
        sb.from('interactions').select('*').eq('person_id', id).is('archived_at', null).order('occurred_at', { ascending: false }).limit(300),
        sb.from('tasks').select('*').eq('person_id', id).is('archived_at', null).order('due_on'),
        sb.from('person_org_links').select('*, organizations(name)').eq('person_id', id).order('ended_on', { nullsFirst: true }),
        sb.from('person_links').select('id,from_person,to_person,nature, other:people!person_links_to_person_fkey(id,full_name)').eq('from_person', id),
        sb.from('person_links').select('id,from_person,to_person,nature, other:people!person_links_from_person_fkey(id,full_name)').eq('to_person', id),
        sb.from('attachments').select('id,name,url').eq('person_id', id).is('archived_at', null),
        sb.from('commands').select('id,type,status,result,updated_at').eq('person_id', id).order('created_at', { ascending: false }).limit(20),
      ]);
      const person = check(p) as Person | null;
      if (!person) { setMissing(true); return; }
      let introducer: string | null = null;
      if (person.introduced_by) {
        const r = await sb.from('people').select('full_name').eq('id', person.introduced_by).maybeSingle();
        introducer = r.data?.full_name ?? null;
      }
      const data: Data = {
        person, interactions: check(i) as Interaction[], tasks: check(t) as Task[], links: check(l) as unknown as OrgLink[],
        plinks: [...(check(a) as unknown as PLink[]).map(x => ({ ...x, dir: 'from' as const })), ...(check(b) as unknown as PLink[]).map(x => ({ ...x, dir: 'to' as const }))],
        attachments: check(x) as Attach[], commands: check(c) as Cmd[], introducer,
      };
      setD(data);
      void cachePut('person:' + id, data);
    } catch (e) {
      const cached = await cacheGet<Data>('person:' + id);
      if (cached) setD({ ...cached, offline: true });
      else if (!navigator.onLine) setMissing(true);
      else fail(e);
    }
  }
  useEffect(() => { void load(); }, [id, dataVersion.value]);

  if (missing) return <><div class="topbar"><BackBtn /><h1>Fiche introuvable</h1></div><div class="content"><Empty icon="user" title="Cette fiche n’existe pas ou n’est pas disponible hors ligne." /></div></>;
  if (!d) return <><div class="topbar"><BackBtn /></div><div class="content"><Spinner /></div></>;

  const p = d.person;
  const dnc = Boolean(p.do_not_contact_at);
  const email = p.contacts.find(c => c.kind === 'email')?.value;
  const phone = p.contacts.find(c => c.kind === 'phone')?.value;
  const wa = p.contacts.find(c => c.kind === 'whatsapp')?.value ?? p.contacts.find(c => c.kind === 'phone' && c.label === 'mobile')?.value ?? phone;
  const openTasks = d.tasks.filter(t => !t.done_at);
  const save = async (v: Partial<Person>) => { try { await updatePerson(p.id, v); setModal(null); bump(); } catch (e) { fail(e); } };

  return (
    <>
      <div class="topbar">
        <BackBtn />
        <h1 class="ellipsis">{p.full_name || '(sans nom)'}</h1>
        {d.offline && <span class="chip warning">copie hors ligne</span>}
        <span class="spacer" />
        <Menu align="right" trigger={(o) => <button class="btn icon ghost" onClick={o} aria-label="Plus d’actions"><Icon name="more" /></button>}>
          {(close) => <>
            <button class="menu-item" onClick={() => { close(); setModal('identity'); }}><Icon name="edit" size={15} />Modifier l’identité</button>
            <button class="menu-item" onClick={() => { close(); void commandeClaude(p.id, 'synthese_relation'); }}><Icon name="sparkle" size={15} />Commander une synthèse à Claude</button>
            <button class="menu-item" onClick={() => { close(); void save({ archived_at: p.archived_at ? null : new Date().toISOString() }); }}><Icon name="archive" size={15} />{p.archived_at ? 'Désarchiver' : 'Archiver'}</button>
          </>}
        </Menu>
      </div>
      <div class="content">
        {p.erased_at && <div class="dnc-banner"><Icon name="ban" />Données personnelles effacées le {fmtDate(p.erased_at)}. Seule une empreinte de l’e-mail est conservée pour ne jamais recontacter.</div>}
        {dnc && !p.erased_at && <div class="dnc-banner"><Icon name="ban" />Ne plus contacter depuis le {fmtDate(p.do_not_contact_at)}{p.do_not_contact_reason ? ` · ${p.do_not_contact_reason}` : ''}. Tout message est bloqué.</div>}
        {p.archived_at && !p.erased_at && <div class="notice warning" style={{ marginBottom: '16px' }}><Icon name="archive" />Fiche archivée le {fmtDate(p.archived_at)}.</div>}

        <div class="record-head">
          <Avatar name={p.full_name} url={p.photo_url} lg />
          <div class="grow">
            <h1>{p.full_name || '(sans nom)'}</h1>
            <div class="sub">
              {p.primary_job_title && <>{p.primary_job_title}{p.primary_org_name ? ' · ' : ''}</>}
              {p.primary_org_id && <a href={'#/o/' + p.primary_org_id}>{p.primary_org_name}</a>}
              {(p.city || p.country) && <> · {[p.city, lbl(COUNTRIES, p.country)].filter(Boolean).join(', ')}</>}
            </div>
            <div class="chips mt-2">
              {p.contact_language && <span class="chip accent">{lbl(LANGUAGES, p.contact_language)}{p.register ? ` · ${lbl(REGISTER, p.register)}` : ''}</span>}
              <span class={'chip lc-' + p.lifecycle}>{lbl(LIFECYCLE, p.lifecycle)}</span>
              {p.segment_ids.map(s => segmentById.value.get(s)).filter(Boolean).map(s => <span key={s!.id} class="chip">{s!.name}</span>)}
              {p.roles.map(r => <span key={r} class="chip">{lbl(ROLES, r)}</span>)}
            </div>
          </div>
          <div class="col" style={{ alignItems: 'flex-end', gap: '6px' }}>
            <Strength value={p.link_strength} onChange={v => save({ link_strength: v })} />
            <span class="xs muted">Dernier échange : {relDays(p.last_interaction_at)}</span>
            {p.next_task_due && <span class={'xs ' + (p.next_task_due < todayISO() ? 'due-late' : 'muted')}>Prochaine action : {fmtDate(p.next_task_due)}</span>}
          </div>
        </div>

        <div class="quick-actions">
          <a class="btn" href={phone && !dnc ? 'tel:' + phone : undefined} aria-disabled={!phone || dnc} onClick={e => (!phone || dnc) && e.preventDefault()} style={!phone || dnc ? { opacity: 0.45 } : undefined}><Icon name="phone" size={16} />Appeler</a>
          <a class="btn" href={wa && !dnc ? 'https://wa.me/' + wa.replace(/[^0-9]/g, '') : undefined} target="_blank" rel="noopener" aria-disabled={!wa || dnc} onClick={e => (!wa || dnc) && e.preventDefault()} style={!wa || dnc ? { opacity: 0.45 } : undefined}><Icon name="whatsapp" size={16} />WhatsApp</a>
          <a class="btn" href={email && !dnc ? 'mailto:' + email : undefined} aria-disabled={!email || dnc} onClick={e => (!email || dnc) && e.preventDefault()} style={!email || dnc ? { opacity: 0.45 } : undefined}><Icon name="mail" size={16} />E-mail</a>
          <button class="btn primary" onClick={() => setModal('interaction')}><Icon name="chat" size={16} />Interaction</button>
          <button class="btn" onClick={() => setModal('task')}><Icon name="bell" size={16} />Relance</button>
        </div>

        <div class="record">
          <div class="col gap-4">
            {openTasks.length > 0 && (
              <div class="card">
                <div class="card-h"><h3>Prochaines actions</h3></div>
                <ul class="list">
                  {openTasks.map(t => (
                    <li key={t.id}>
                      <button class="tick" aria-label={'Marquer comme faite : ' + t.title} onClick={async () => { try { await setTaskDone(t.id, true); toast('Relance cochée', 'success'); bump(); } catch (e) { fail(e); } }}><Icon name="check" size={14} /></button>
                      <div class="grow"><div class="strong">{t.title}</div><div class={'small ' + (t.due_on < todayISO() ? 'due-late' : 'muted')}>{fmtDate(t.due_on)}</div></div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div class="card">
              <div class="card-h"><h3>Historique</h3><span class="badge">{d.interactions.length}</span></div>
              <div class="card-b">
                <NoteComposer personId={p.id} disabled={Boolean(p.erased_at)} />
                {d.interactions.length === 0 ? <p class="muted small mt-3">Aucun échange enregistré.</p> : (
                  <ul class="timeline mt-3">
                    {d.interactions.map(i => <TimelineItem key={i.id} i={i} />)}
                  </ul>
                )}
              </div>
            </div>
          </div>

          <div class="record-side">
            <SideCard title="Coordonnées" onEdit={p.erased_at ? undefined : () => setModal('contacts')}>
              {p.contacts.length === 0 ? <p class="muted small">Aucune coordonnée.</p> : p.contacts.map((c, k) => (
                <div key={k} class="contact-line">
                  <Icon name={c.kind === 'email' ? 'mail' : c.kind === 'phone' ? 'phone' : c.kind === 'whatsapp' ? 'whatsapp' : c.kind === 'linkedin' ? 'linkedin' : 'globe'} size={15} />
                  <div class="grow" style={{ minWidth: 0 }}>
                    <div class="ellipsis">{c.kind === 'linkedin' || c.kind === 'site' ? <a href={normUrl(c.value)} target="_blank" rel="noopener noreferrer">{c.value}</a> : c.kind === 'phone' || c.kind === 'whatsapp' ? prettyPhone(c.value) : c.value}
                      {c.label && <span class="muted xs"> · {c.label}</span>}</div>
                    <div class="src">{c.source ? `Source : ${c.source}` : 'Source non indiquée'}{c.date ? ` · ${fmtDate(c.date)}` : ''}</div>
                  </div>
                </div>
              ))}
            </SideCard>

            <SideCard title="Organisations" onEdit={() => setModal('orgs')}>
              {d.links.length === 0 ? <p class="muted small">Aucune organisation.</p> : d.links.map(l => (
                <div key={l.id} class="contact-line">
                  <Icon name="org" size={15} />
                  <div class="grow">
                    <a href={'#/o/' + l.org_id} class="strong">{l.organizations?.name}</a>
                    <div class="src">{l.job_title ?? 'Fonction non précisée'}{l.is_decision_maker ? ' · décideur' : ''}{l.ended_on ? ` · jusqu’au ${fmtDate(l.ended_on)}` : l.started_on ? ` · depuis ${fmtDate(l.started_on)}` : ''}</div>
                  </div>
                </div>
              ))}
            </SideCard>

            <SideCard title="Relation" onEdit={p.erased_at ? undefined : () => setModal('relation')}>
              <dl class="kv">
                <dt>Rencontre</dt><dd>{p.origin || '—'}{p.met_on ? ` (${fmtDate(p.met_on)})` : ''}</dd>
                <dt>Présenté par</dt><dd>{p.introduced_by ? <a href={'#/p/' + p.introduced_by}>{d.introducer ?? 'voir'}</a> : '—'}</dd>
                <dt>Force du lien</dt><dd><Strength value={p.link_strength} /></dd>
                <dt>Nouvelles</dt><dd>{lbl(FREQUENCY, p.checkin_frequency)}{p.checkin_manual ? ' (réglée à la main)' : ' (selon les segments)'}</dd>
                <dt>Fuseau</dt><dd>{p.timezone ?? '—'}</dd>
              </dl>
              {d.plinks.length > 0 && <div class="mt-3">{d.plinks.map(l => (
                <div key={l.id} class="contact-line"><Icon name="link" size={15} />
                  <span class="grow">{l.dir === 'from' ? lbl(LINK_NATURES, l.nature) : `${lbl(LINK_NATURES, l.nature)} (lien inverse)`} <a href={'#/p/' + l.other?.id}>{l.other?.full_name}</a></span>
                  <button class="btn ghost sm icon" aria-label="Retirer le lien" onClick={async () => { if (confirm('Retirer ce lien ?')) { check(await sb.from('person_links').delete().eq('id', l.id)); bump(); } }}><Icon name="close" size={13} /></button>
                </div>
              ))}</div>}
              {!p.erased_at && <button class="btn sm mt-2" onClick={() => setModal('plink')}><Icon name="plus" size={14} />Relier à une personne</button>}
            </SideCard>

            <SideCard title="Classement" onEdit={p.erased_at ? undefined : () => setModal('classify')}>
              <dl class="kv">
                <dt>Cycle de vie</dt><dd>{lbl(LIFECYCLE, p.lifecycle)}{p.lifecycle_resume_on ? ` · reprise ${fmtDate(p.lifecycle_resume_on)}` : ''}</dd>
                <dt>Rôles</dt><dd>{p.roles.map(r => lbl(ROLES, r)).join(', ') || '—'}</dd>
                <dt>Segments</dt><dd>{p.segment_ids.map(s => segmentById.value.get(s)?.name).filter(Boolean).join(', ') || '—'}</dd>
                <dt>Étiquettes</dt><dd>{p.tags.join(', ') || '—'}</dd>
                <dt>Langues parlées</dt><dd>{p.languages.map(l => lbl(LANGUAGES, l)).join(', ') || '—'}</dd>
              </dl>
            </SideCard>

            {customFields.value.some(f => f.object === 'people' && !f.archived_at) && (
              <SideCard title="Champs personnalisés" onEdit={() => setModal('custom')}>
                <CustomFieldsView object="people" values={p.custom} />
              </SideCard>
            )}

            <SideCard title="Notes" onEdit={p.erased_at ? undefined : () => setModal('notes')}>
              <p class="small" style={{ whiteSpace: 'pre-wrap' }}>{p.notes || <span class="muted">Aucune note.</span>}</p>
            </SideCard>

            <SideCard title="Pièces" onEdit={p.erased_at ? undefined : () => setModal('attach')}>
              {d.attachments.length === 0 ? <p class="muted small">Aucune pièce (lien Drive ou fichier).</p> : d.attachments.map(a => (
                <div key={a.id} class="contact-line"><Icon name="note" size={15} /><a class="grow ellipsis" href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a></div>
              ))}
            </SideCard>

            {d.commands && d.commands.length > 0 && (
              <SideCard title="Commandes Claude">
                {d.commands.map(c => (
                  <div key={c.id} class="contact-line"><Icon name="sparkle" size={15} />
                    <span class="grow">{lbl(COMMAND_TYPES, c.type)}</span>
                    <span class={'chip ' + (c.status === 'prete' ? 'accent' : '')}>{c.status.replace('_', ' ')}</span>
                  </div>
                ))}
              </SideCard>
            )}

            <Compliance p={p} onEdit={() => setModal('legal')} onChanged={() => { bump(); }} />
          </div>
        </div>
      </div>

      {modal === 'interaction' && <InteractionModal personId={p.id} dnc={dnc} onClose={() => setModal(null)} />}
      {modal === 'task' && <TaskModal personId={p.id} name={p.full_name} onClose={() => setModal(null)} />}
      {modal === 'identity' && <IdentityModal p={p} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'contacts' && <ContactsModal p={p} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'relation' && <RelationModal p={p} introducer={d.introducer ?? null} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'classify' && <ClassifyModal p={p} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'notes' && <NotesModal p={p} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'custom' && <CustomFieldsEditor object="people" values={p.custom} onClose={() => setModal(null)} onSave={v => save({ custom: v })} />}
      {modal === 'legal' && <LegalModal p={p} onClose={() => setModal(null)} onSave={save} />}
      {modal === 'orgs' && <OrgLinksModal personId={p.id} links={d.links} onClose={() => setModal(null)} />}
      {modal === 'plink' && <PersonLinkModal personId={p.id} onClose={() => setModal(null)} />}
      {modal === 'attach' && <AttachModal personId={p.id} onClose={() => setModal(null)} />}
    </>
  );
}

export function BackBtn() {
  return <button class="btn ghost icon" onClick={() => history.length > 1 ? history.back() : go('contacts')} aria-label="Retour"><Icon name="arrowLeft" /></button>;
}

export function SideCard({ title, onEdit, children }: { title: string; onEdit?: () => void; children: preact.ComponentChildren }) {
  return (
    <div class="card">
      <div class="card-h"><h3 class="grow">{title}</h3>{onEdit && <button class="btn ghost sm" onClick={onEdit} aria-label={'Modifier : ' + title}><Icon name="edit" size={14} />Modifier</button>}</div>
      <div class="card-b">{children}</div>
    </div>
  );
}

export async function commandeClaude(personId: string | null, type: string, payload: Record<string, unknown> = {}, orgId: string | null = null) {
  try {
    check(await sb.from('commands').insert({ workspace_id: wsId(), person_id: personId, org_id: orgId, type, payload }));
    toast('Commande ajoutée. Pour la faire traiter : « Traite les commandes Rete » dans une conversation Claude.', 'success');
    bump();
  } catch (e) { fail(e); }
}

export function TimelineItem({ i }: { i: Interaction }) {
  const icon = i.kind === 'note' ? 'note' : i.kind === 'systeme' ? 'shield' : i.channel === 'mail' ? 'mail' : i.channel === 'telephone' ? 'phone' : i.channel === 'whatsapp' ? 'whatsapp' : i.channel === 'linkedin' ? 'linkedin' : i.channel === 'rendez_vous' ? 'calendar' : 'chat';
  const cls = i.kind === 'systeme' ? 'sys' : i.direction === 'sortant' ? 'out' : '';
  const head = i.kind === 'note' ? 'Note' : i.kind === 'systeme' ? 'Système' : `${lbl(CHANNELS, i.channel) || 'Échange'}${i.direction ? (i.direction === 'sortant' ? ' sortant' : ' entrant') : ''}`;
  return (
    <li>
      <span class={'tl-icon ' + cls}><Icon name={icon} size={15} /></span>
      <div class="tl-body">
        <div class="row wrap"><span class="strong small">{head}</span>
          {i.outcome && <span class={'chip ' + (i.outcome === 'positive' ? 'success' : i.outcome === 'negative' ? 'danger' : '')}>{lbl(OUTCOMES, i.outcome)}</span>}
          <span class="spacer" /><span class="xs muted">{fmtDate(i.occurred_at, true)}</span></div>
        {i.summary && <p class="small">{i.summary}</p>}
        {i.summary === null && i.kind !== 'note' && <p class="small muted">(contenu effacé)</p>}
      </div>
    </li>
  );
}

function NoteComposer({ personId, orgId, disabled }: { personId?: string; orgId?: string; disabled?: boolean }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (disabled) return null;
  async function add() {
    if (!text.trim()) return;
    setBusy(true);
    try { await addInteraction({ person_id: personId ?? null, org_id: orgId ?? null, kind: 'note', summary: text.trim() }); setText(''); bump(); }
    catch (e) { fail(e); } finally { setBusy(false); }
  }
  return (
    <div class="composer">
      <textarea class="textarea" placeholder="Ajouter une note…" aria-label="Nouvelle note" value={text} rows={2}
        onInput={e => setText((e.target as HTMLTextAreaElement).value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void add(); }} />
      <div class="row">
        <DictationButton onText={t => setText(x => (x ? x + ' ' : '') + t)} />
        <span class="spacer" />
        <button class="btn primary sm" disabled={!text.trim() || busy} onClick={add}>Ajouter la note</button>
      </div>
    </div>
  );
}
export { NoteComposer };

export function InteractionModal({ personId, orgId, dnc, onClose }: { personId?: string; orgId?: string; dnc?: boolean; onClose: () => void }) {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [v, setV] = useState({ channel: 'telephone', direction: 'sortant', occurred_at: now, summary: '', outcome: '' });
  const [follow, setFollow] = useState('');
  const set = (k: string, x: string) => setV(o => ({ ...o, [k]: x }));
  async function save() {
    try {
      await addInteraction({ person_id: personId ?? null, org_id: orgId ?? null, channel: v.channel, direction: v.direction, summary: v.summary.trim() || null, outcome: v.outcome || null, occurred_at: new Date(v.occurred_at).toISOString() });
      if (follow) await addTask({ person_id: personId ?? null, org_id: orgId ?? null, title: 'Relancer', due_on: todayISO(Number(follow)) });
      toast('Interaction enregistrée', 'success');
      bump();
      onClose();
    } catch (e) { fail(e); }
  }
  return (
    <Modal title="Nouvelle interaction" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" onClick={save}>Enregistrer</button></>}>
      {dnc && v.direction === 'sortant' && <div class="notice danger"><Icon name="ban" />Ce contact s’est opposé à tout message. N’enregistre ici qu’un échange qu’il a lui-même initié.</div>}
      <div class="grid-2">
        <Field label="Canal"><Select value={v.channel} onChange={x => set('channel', x)} options={CHANNELS} /></Field>
        <Field label="Sens"><Select value={v.direction} onChange={x => set('direction', x)} options={{ sortant: 'Sortant (moi)', entrant: 'Entrant (lui ou elle)' }} /></Field>
        <Field label="Date et heure"><input class="input" type="datetime-local" value={v.occurred_at} onInput={e => set('occurred_at', (e.target as HTMLInputElement).value)} /></Field>
        <Field label="Résultat"><Select value={v.outcome} onChange={x => set('outcome', x)} options={OUTCOMES} empty="—" /></Field>
      </div>
      <Field label="Résumé">
        <textarea class="textarea" value={v.summary} onInput={e => set('summary', (e.target as HTMLTextAreaElement).value)} />
      </Field>
      <div class="row"><DictationButton onText={t => set('summary', (v.summary ? v.summary + ' ' : '') + t)} /><span class="xs muted">Dicter le résumé</span></div>
      <div class="col"><span class="label">Programmer une relance</span>
        <div class="chips">{[['', 'Non'], ['2', 'Dans 2 j'], ['7', '1 semaine'], ['14', '2 semaines'], ['30', '1 mois']].map(([k, l]) => (
          <button key={k} class="chip" aria-pressed={follow === k} onClick={() => setFollow(k)}>{l}</button>
        ))}</div>
      </div>
    </Modal>
  );
}

export function TaskModal({ personId, orgId, name, onClose }: { personId?: string; orgId?: string; name: string; onClose: () => void }) {
  const [title, setTitle] = useState(`Relancer ${name}`.trim());
  const [due, setDue] = useState(todayISO(7));
  async function save() {
    try { await addTask({ person_id: personId ?? null, org_id: orgId ?? null, title: title.trim() || 'Relance', due_on: due }); toast('Relance programmée', 'success'); bump(); onClose(); }
    catch (e) { fail(e); }
  }
  return (
    <Modal title="Programmer une relance" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" onClick={save}>Programmer</button></>}>
      <Field label="Quoi"><input class="input" value={title} onInput={e => setTitle((e.target as HTMLInputElement).value)} /></Field>
      <div class="chips">{[[1, 'Demain'], [2, 'Dans 2 j'], [7, '1 semaine'], [14, '2 semaines'], [30, '1 mois'], [90, '3 mois']].map(([d, l]) => (
        <button key={d} class="chip" aria-pressed={due === todayISO(Number(d))} onClick={() => setDue(todayISO(Number(d)))}>{l}</button>
      ))}</div>
      <Field label="Échéance"><input class="input" type="date" value={due} onInput={e => setDue((e.target as HTMLInputElement).value)} /></Field>
    </Modal>
  );
}

function IdentityModal({ p, onClose, onSave }: { p: Person; onClose: () => void; onSave: (v: Partial<Person>) => void }) {
  const [v, setV] = useState({ first_name: p.first_name, last_name: p.last_name, photo_url: p.photo_url ?? '', country: p.country ?? '', city: p.city ?? '', timezone: p.timezone ?? '', contact_language: p.contact_language ?? '', register: p.register ?? '', languages: p.languages });
  const set = (k: string, x: unknown) => setV(o => ({ ...o, [k]: x }));
  return (
    <Modal title="Identité et langues" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" onClick={() => onSave({ ...v, photo_url: v.photo_url || null, country: v.country || null, city: v.city || null, timezone: v.timezone || null, contact_language: v.contact_language || null, register: v.register || null })}>Enregistrer</button></>}>
      <div class="grid-2">
        <Field label="Prénom"><input class="input" value={v.first_name} onInput={e => set('first_name', (e.target as HTMLInputElement).value)} /></Field>
        <Field label="Nom"><input class="input" value={v.last_name} onInput={e => set('last_name', (e.target as HTMLInputElement).value)} /></Field>
        <Field label="Pays"><Select value={v.country} empty="—" options={COUNTRIES} onChange={x => setV(o => ({ ...o, country: x, timezone: o.timezone || COUNTRY_TZ[x] || '', contact_language: o.contact_language || COUNTRY_LANG[x] || '' }))} /></Field>
        <Field label="Ville"><input class="input" value={v.city} onInput={e => set('city', (e.target as HTMLInputElement).value)} /></Field>
        <Field label="Langue de contact"><Select value={v.contact_language} empty="—" options={LANGUAGES} onChange={x => set('contact_language', x)} /></Field>
        <Field label="Registre"><Select value={v.register} empty="—" options={REGISTER} onChange={x => set('register', x)} /></Field>
        <Field label="Fuseau horaire" hint="Déduit du pays, modifiable"><input class="input" value={v.timezone} onInput={e => set('timezone', (e.target as HTMLInputElement).value)} /></Field>
        <Field label="Photo (adresse d’une image)"><input class="input" value={v.photo_url} onInput={e => set('photo_url', (e.target as HTMLInputElement).value)} /></Field>
      </div>
      <div class="col"><span class="label">Langues parlées</span><ChipSelect options={LANGUAGES} value={v.languages} onChange={x => set('languages', x)} /></div>
    </Modal>
  );
}

function ContactsModal({ p, onClose, onSave }: { p: Person; onClose: () => void; onSave: (v: Partial<Person>) => void }) {
  const [items, setItems] = useState<ContactItem[]>(p.contacts.map(c => ({ ...c })));
  const [err, setErr] = useState('');
  const upd = (k: number, patch: Partial<ContactItem>) => setItems(xs => xs.map((x, i) => i === k ? { ...x, ...patch } : x));
  function save() {
    const out: ContactItem[] = [];
    for (const c of items) {
      const value = c.value.trim();
      if (!value) continue;
      if (c.kind === 'email' && !isEmail(value)) { setErr(`E-mail invalide : ${value}`); return; }
      const n: ContactItem = { ...c, value: c.kind === 'email' ? normEmail(value) : value };
      if (c.kind === 'phone' || c.kind === 'whatsapp') n.norm = normPhone(value, p.country ?? 'FR');
      out.push(n);
    }
    onSave({ contacts: out });
  }
  return (
    <Modal title="Coordonnées" wide onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" onClick={save}>Enregistrer</button></>}>
      {err && <div class="notice danger">{err}</div>}
      <p class="small muted">Chaque coordonnée garde sa source et sa date (RGPD et fiabilité).</p>
      {items.map((c, k) => (
        <div key={k} class="panel col" style={{ gap: '8px' }}>
          <div class="row wrap">
            <Select class="grow" value={c.kind} options={CONTACT_KINDS} onChange={x => upd(k, { kind: x as ContactItem['kind'] })} label="Type" />
            <input class="input grow" style={{ flex: 2, minWidth: '180px' }} placeholder="Valeur" value={c.value} onInput={e => upd(k, { value: (e.target as HTMLInputElement).value })} aria-label="Valeur" />
            <button class="btn ghost icon" aria-label="Retirer" onClick={() => setItems(xs => xs.filter((_, i) => i !== k))}><Icon name="close" /></button>
          </div>
          <div class="grid-3">
            <Select value={c.label ?? ''} empty="Libellé" label="Libellé" options={c.kind === 'email' ? { pro: 'Pro', perso: 'Perso' } : c.kind === 'phone' || c.kind === 'whatsapp' ? { mobile: 'Mobile', fixe: 'Fixe', pro: 'Pro', perso: 'Perso' } : { pro: 'Pro', perso: 'Perso' }} onChange={x => upd(k, { label: x || undefined })} />
            <input class="input" placeholder="Source (ex. carte de visite)" aria-label="Source" value={c.source ?? ''} onInput={e => upd(k, { source: (e.target as HTMLInputElement).value })} />
            <input class="input" type="date" aria-label="Date de la source" value={c.date ?? ''} onInput={e => upd(k, { date: (e.target as HTMLInputElement).value })} />
          </div>
        </div>
      ))}
      <div class="row wrap">
        {Object.entries(CONTACT_KINDS).map(([k, l]) => (
          <button key={k} class="btn sm" onClick={() => setItems(xs => [...xs, { kind: k as ContactItem['kind'], value: '', label: k === 'email' ? 'pro' : undefined, source: 'saisie manuelle', date: todayISO() }])}><Icon name="plus" size={13} />{l}</button>
        ))}
      </div>
    </Modal>
  );
}

function RelationModal({ p, introducer, onClose, onSave }: { p: Person; introducer: string | null; onClose: () => void; onSave: (v: Partial<Person>) => void }) {
  const [v, setV] = useState({ origin: p.origin ?? '', met_on: p.met_on ?? '', link_strength: p.link_strength, checkin_manual: p.checkin_manual, checkin_frequency: p.checkin_frequency, introduced_by: p.introduced_by });
  const [intro, setIntro] = useState(introducer);
  return (
    <Modal title="Relation" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" onClick={() => onSave({ ...v, origin: v.origin || null, met_on: v.met_on || null })}>Enregistrer</button></>}>
      <Field label="Contexte de la rencontre (où, quand, comment)"><textarea class="textarea" rows={2} value={v.origin} onInput={e => setV(o => ({ ...o, origin: (e.target as HTMLTextAreaElement).value }))} /></Field>
      <Field label="Date de la rencontre"><input class="input" type="date" value={v.met_on} onInput={e => setV(o => ({ ...o, met_on: (e.target as HTMLInputElement).value }))} /></Field>
      <div class="col"><span class="label">Présenté par</span>
        {v.introduced_by ? <div class="row"><span class="chip accent">{intro ?? 'Personne liée'}</span><button class="btn ghost sm" onClick={() => setV(o => ({ ...o, introduced_by: null }))}>Retirer</button></div>
          : <PersonPicker exclude={p.id} onPick={h => { setV(o => ({ ...o, introduced_by: h.id })); setIntro(h.label); }} />}
      </div>
      <div class="col"><span class="label">Force du lien</span><Strength value={v.link_strength} onChange={x => setV(o => ({ ...o, link_strength: x }))} /></div>
      <div class="col"><span class="label">Prise de nouvelles</span>
        <label class="check"><input type="radio" name="freq" checked={!v.checkin_manual} onChange={() => setV(o => ({ ...o, checkin_manual: false }))} />Selon les segments (recommandé)</label>
        <label class="check"><input type="radio" name="freq" checked={v.checkin_manual} onChange={() => setV(o => ({ ...o, checkin_manual: true }))} />Réglage manuel</label>
        {v.checkin_manual && <div class="chips">{Object.entries(FREQUENCY).map(([k, l]) => <button key={k} class="chip" aria-pressed={v.checkin_frequency === k} onClick={() => setV(o => ({ ...o, checkin_frequency: k }))}>{l}</button>)}</div>}
      </div>
    </Modal>
  );
}

function ClassifyModal({ p, onClose, onSave }: { p: Person; onClose: () => void; onSave: (v: Partial<Person>) => void }) {
  const [v, setV] = useState({ lifecycle: p.lifecycle, lifecycle_resume_on: p.lifecycle_resume_on ?? '', roles: p.roles, segment_ids: p.segment_ids, tags: p.tags.join(', ') });
  const groups = new Map<string, [string, string][]>();
  for (const s of activeSegments.value.filter(s => s.kind === 'static')) {
    const g = s.group_name || 'Autres';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push([s.id, s.name]);
  }
  return (
    <Modal title="Classement" wide onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" onClick={() => onSave({ lifecycle: v.lifecycle, lifecycle_resume_on: v.lifecycle === 'pas_maintenant' ? v.lifecycle_resume_on || null : null, roles: v.roles, segment_ids: v.segment_ids, tags: v.tags.split(',').map(t => t.trim()).filter(Boolean) })}>Enregistrer</button></>}>
      <div class="col"><span class="label">Cycle de vie</span>
        <div class="chips">{Object.entries(LIFECYCLE).filter(([k]) => k !== 'ne_plus_contacter' || p.lifecycle === k).map(([k, l]) => <button key={k} class="chip" aria-pressed={v.lifecycle === k} onClick={() => setV(o => ({ ...o, lifecycle: k }))}>{l}</button>)}</div>
        <span class="xs muted">« Ne plus contacter » s’enregistre dans le bloc Conformité (opposition datée).</span>
      </div>
      {v.lifecycle === 'pas_maintenant' && <Field label="Date de reprise"><input class="input" type="date" value={v.lifecycle_resume_on} onInput={e => setV(o => ({ ...o, lifecycle_resume_on: (e.target as HTMLInputElement).value }))} /></Field>}
      <div class="col"><span class="label">Rôles</span><ChipSelect options={ROLES} value={v.roles} onChange={x => setV(o => ({ ...o, roles: x }))} /></div>
      <div class="col"><span class="label">Segments</span>
        {[...groups.entries()].map(([g, opts]) => <div key={g} class="col" style={{ gap: '4px' }}><span class="xs muted">{g}</span><ChipSelect options={opts} value={v.segment_ids} onChange={x => setV(o => ({ ...o, segment_ids: x }))} label={g} /></div>)}
      </div>
      <Field label="Étiquettes (séparées par des virgules)"><input class="input" value={v.tags} onInput={e => setV(o => ({ ...o, tags: (e.target as HTMLInputElement).value }))} /></Field>
    </Modal>
  );
}

function NotesModal({ p, onClose, onSave }: { p: Person; onClose: () => void; onSave: (v: Partial<Person>) => void }) {
  const [t, setT] = useState(p.notes ?? '');
  return (
    <Modal title="Notes" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" onClick={() => onSave({ notes: t || null })}>Enregistrer</button></>}>
      <textarea class="textarea" rows={8} value={t} onInput={e => setT((e.target as HTMLTextAreaElement).value)} aria-label="Notes" />
      <div class="row"><DictationButton onText={x => setT(o => (o ? o + ' ' : '') + x)} /><span class="xs muted">Dicter</span></div>
    </Modal>
  );
}

function LegalModal({ p, onClose, onSave }: { p: Person; onClose: () => void; onSave: (v: Partial<Person>) => void }) {
  const [lb, setLb] = useState<Record<string, LegalBasis>>({ ...p.legal_bases });
  const set = (ch: string, patch: Partial<LegalBasis>) => setLb(o => ({ ...o, [ch]: { ...(o[ch] ?? { basis: '' }), ...patch } }));
  return (
    <Modal title="Bases légales par canal" wide onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" onClick={() => { const out: Record<string, LegalBasis> = {}; for (const [k, v] of Object.entries(lb)) if (v.basis) out[k] = v; onSave({ legal_bases: out }); }}>Enregistrer</button></>}>
      <p class="small muted">Garde-fous techniques, pas un conseil juridique. Le consentement se date et se prouve (formulaire, mail, échange écrit).</p>
      {(['email', 'phone', 'whatsapp'] as const).map(ch => (
        <div key={ch} class="panel col" style={{ gap: '8px' }}>
          <span class="strong">{ch === 'email' ? 'E-mail' : ch === 'phone' ? 'Téléphone' : 'WhatsApp'}</span>
          <div class="grid-3">
            <Select value={lb[ch]?.basis ?? ''} empty="Non renseignée" options={LEGAL_BASES} onChange={x => set(ch, { basis: x })} label="Base légale" />
            <input class="input" type="date" aria-label="Date" value={lb[ch]?.date ?? ''} onInput={e => set(ch, { date: (e.target as HTMLInputElement).value })} />
            <input class="input" placeholder="Preuve (ex. mail du 12.01)" aria-label="Preuve" value={lb[ch]?.proof ?? ''} onInput={e => set(ch, { proof: (e.target as HTMLInputElement).value })} />
          </div>
        </div>
      ))}
    </Modal>
  );
}

function Compliance({ p, onEdit, onChanged }: { p: Person; onEdit: () => void; onChanged: () => void }) {
  const [log, setLog] = useState<{ at: string; actor: string; action: string; changes: Record<string, unknown> | null }[] | null>(null);
  async function oppose() {
    const reason = prompt('Opposition : motif ou canal (facultatif)', 'Demande de ne plus être contacté');
    if (reason === null) return;
    try { check(await sb.rpc('record_opposition', { pid: p.id, reason: reason || null })); toast('Opposition enregistrée et datée', 'success'); onChanged(); }
    catch (e) { fail(e); }
  }
  async function erase() {
    if (!confirmTwice(
      `Effacer les données personnelles de ${p.full_name} ? La fiche est anonymisée, l’historique vidé de son contenu. Une empreinte de l’e-mail est gardée pour ne jamais recontacter cette personne.`,
      'Confirmer une seconde fois : cette action est définitive.')) return;
    try { check(await sb.rpc('erase_person', { pid: p.id })); toast('Données personnelles effacées', 'success'); onChanged(); }
    catch (e) { fail(e); }
  }
  async function exportPerson() {
    try {
      const [i, t, l] = await Promise.all([
        sb.from('interactions').select('occurred_at,kind,channel,direction,summary,outcome').eq('person_id', p.id),
        sb.from('tasks').select('title,due_on,done_at').eq('person_id', p.id),
        sb.from('person_org_links').select('job_title,started_on,ended_on, organizations(name)').eq('person_id', p.id),
      ]);
      const { search_text: _s, name_norm: _n, email_norms: _e, phone_norms: _p, ...person } = p as Person & Record<string, unknown>;
      void _s; void _n; void _e; void _p;
      const data = { exporte_le: new Date().toISOString(), personne: person, organisations: l.data, interactions: i.data, taches: t.data };
      download(`donnees_${p.id.slice(0, 8)}.json`, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    } catch (e) { fail(e); }
  }
  async function showLog() {
    const r = await sb.from('audit_log').select('at,actor,action,changes').eq('row_id', p.id).order('at', { ascending: false }).limit(100);
    setLog(r.data ?? []);
  }
  const email = p.legal_bases?.email;
  return (
    <div class="card">
      <div class="card-h"><h3 class="grow">Conformité</h3>{!p.erased_at && <button class="btn ghost sm" onClick={onEdit}><Icon name="edit" size={14} />Modifier</button>}</div>
      <div class="card-b col">
        <dl class="kv">
          {(['email', 'phone', 'whatsapp'] as const).map(ch => (
            <><dt key={ch + 'k'}>{ch === 'email' ? 'E-mail' : ch === 'phone' ? 'Téléphone' : 'WhatsApp'}</dt>
              <dd key={ch + 'v'}>{p.legal_bases?.[ch]?.basis ? `${lbl(LEGAL_BASES, p.legal_bases[ch].basis)}${p.legal_bases[ch].date ? ` (${fmtDate(p.legal_bases[ch].date)})` : ''}` : <span class="muted">non renseignée</span>}</dd></>
          ))}
          <dt>Opposition</dt><dd>{p.do_not_contact_at ? `oui, le ${fmtDate(p.do_not_contact_at)}` : 'non'}</dd>
        </dl>
        {!email?.basis && !p.erased_at && <div class="notice warning"><Icon name="shield" />Sans base légale pour l’e-mail, ce contact restera hors de toute campagne.</div>}
        <div class="row wrap">
          {!p.do_not_contact_at && !p.erased_at && <button class="btn sm danger" onClick={oppose}><Icon name="ban" size={14} />Ne plus contacter</button>}
          {!p.erased_at && <button class="btn sm" onClick={exportPerson}><Icon name="download" size={14} />Exporter ses données</button>}
          <button class="btn sm ghost" onClick={showLog}>Journal</button>
          {!p.erased_at && <button class="btn sm danger" onClick={erase}><Icon name="trash" size={14} />Effacer les données personnelles</button>}
        </div>
      </div>
      {log && (
        <Modal title="Journal des modifications" wide onClose={() => setLog(null)}>
          {log.length === 0 ? <p class="muted">Aucune entrée.</p> : (
            <table class="simple"><thead><tr><th>Date</th><th>Par</th><th>Action</th><th>Champs</th></tr></thead>
              <tbody>{log.map((l, k) => <tr key={k}><td class="nowrap">{fmtDate(l.at, true)}</td><td>{l.actor === 'user' ? 'moi' : l.actor}</td><td>{l.action}</td><td class="small">{l.changes ? Object.keys(l.changes).join(', ') : '—'}</td></tr>)}</tbody>
            </table>
          )}
        </Modal>
      )}
    </div>
  );
}

function OrgLinksModal({ personId, links, onClose }: { personId: string; links: OrgLink[]; onClose: () => void }) {
  const [org, setOrg] = useState<{ id: string | null; label: string } | null>(null);
  const [title, setTitle] = useState('');
  const [dm, setDm] = useState(false);
  async function add() {
    if (!org) return;
    try {
      const oid = org.id ?? await findOrCreateOrg(org.label);
      await linkPersonOrg(personId, oid, title, dm);
      toast('Organisation liée', 'success'); bump(); onClose();
    } catch (e) { fail(e); }
  }
  async function end(id: string) {
    try { check(await sb.from('person_org_links').update({ ended_on: todayISO() }).eq('id', id)); bump(); toast('Lien clos (historique conservé)'); }
    catch (e) { fail(e); }
  }
  return (
    <Modal title="Organisations" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Fermer</button><button class="btn primary" disabled={!org} onClick={add}>Lier</button></>}>
      {links.filter(l => !l.ended_on).map(l => (
        <div key={l.id} class="row panel"><span class="grow"><b>{l.organizations?.name}</b> · {l.job_title ?? '—'}</span><button class="btn sm" onClick={() => end(l.id)}>A quitté</button></div>
      ))}
      <span class="label mt-2">Ajouter</span>
      {org ? <div class="row"><span class="chip accent">{org.label}{org.id ? '' : ' (nouvelle)'}</span><button class="btn ghost sm" onClick={() => setOrg(null)}>Changer</button></div> : <OrgPicker onPick={setOrg} />}
      <Field label="Fonction"><input class="input" value={title} onInput={e => setTitle((e.target as HTMLInputElement).value)} /></Field>
      <label class="check"><input type="checkbox" checked={dm} onChange={e => setDm((e.target as HTMLInputElement).checked)} />Décideur</label>
    </Modal>
  );
}

function PersonLinkModal({ personId, onClose }: { personId: string; onClose: () => void }) {
  const [other, setOther] = useState<{ id: string; label: string } | null>(null);
  const [nature, setNature] = useState('collegue');
  async function save() {
    if (!other) return;
    try { check(await sb.from('person_links').insert({ id: uuid(), workspace_id: wsId(), from_person: personId, to_person: other.id, nature })); bump(); onClose(); }
    catch (e) { fail(e); }
  }
  return (
    <Modal title="Relier à une personne" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" disabled={!other} onClick={save}>Relier</button></>}>
      <div class="chips">{Object.entries(LINK_NATURES).map(([k, l]) => <button key={k} class="chip" aria-pressed={nature === k} onClick={() => setNature(k)}>{l}</button>)}</div>
      {other ? <div class="row"><span class="chip accent">{other.label}</span><button class="btn ghost sm" onClick={() => setOther(null)}>Changer</button></div> : <PersonPicker exclude={personId} onPick={setOther} />}
      <p class="xs muted">« M’a présenté » : la personne choisie t’a présenté ce contact. Sert à retrouver les chemins de recommandation.</p>
    </Modal>
  );
}

function AttachModal({ personId, orgId, onClose }: { personId?: string; orgId?: string; onClose: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  async function save() {
    try { check(await sb.from('attachments').insert({ workspace_id: wsId(), person_id: personId ?? null, org_id: orgId ?? null, name: name.trim() || url, url: normUrl(url) })); bump(); onClose(); }
    catch (e) { fail(e); }
  }
  return (
    <Modal title="Ajouter une pièce" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" disabled={!url.trim()} onClick={save}>Ajouter</button></>}>
      <Field label="Nom"><input class="input" value={name} onInput={e => setName((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Lien (Drive ou autre)"><input class="input" value={url} onInput={e => setUrl((e.target as HTMLInputElement).value)} /></Field>
      <p class="xs muted">Le fichier reste sur Drive : Rete garde seulement le lien, sans changer ses droits de partage.</p>
    </Modal>
  );
}
export { AttachModal };
void isDemo;
