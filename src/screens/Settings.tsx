import { useEffect, useState } from 'preact/hooks';
import { sb, check } from '../lib/supabase';
import {
  wsId, workspaces, currentWs, isDemo, selectWs, segments, customFields, loadWorkspaceMeta, fail, toast, bump,
  themePref, setTheme, session, dataVersion,
} from '../lib/store';
import type { Segment, CustomField, Filters } from '../lib/types';
import { FREQUENCY, AUDIENCE_STATUS, COUNTRIES, COMMAND_TYPES, lbl } from '../lib/labels';
import { exportJson, exportXlsx, buildBackup, restoreBackup, lastBackupDays, download, type Backup } from '../lib/exporter';
import { seedDemo, testCsv } from '../lib/demo';
import { clearCache } from '../lib/offline';
import { fmtDate, relDays } from '../lib/norm';
import { go } from '../lib/router';
import { Icon, Modal, Field, Select, Spinner } from '../ui/kit';
import { FilterPanel } from '../ui/FilterPanel';

const TABS = [
  ['general', 'Général'], ['segments', 'Segments'], ['champs', 'Champs personnalisés'], ['conformite', 'Conformité'],
  ['donnees', 'Export et sauvegarde'], ['demo', 'Mode démo'], ['commandes', 'Commandes Claude'],
] as const;

export function Settings({ tab }: { tab?: string }) {
  const t = tab && TABS.some(([k]) => k === tab) ? tab : 'general';
  return (
    <>
      <div class="topbar"><h1>Réglages</h1></div>
      <div class="content narrow">
        <div class="settings-nav btn-group" style={{ flexWrap: 'wrap' }} role="tablist">
          {TABS.map(([k, l]) => <button key={k} role="tab" class="btn sm" aria-pressed={t === k} aria-selected={t === k} onClick={() => go('reglages/' + k)}>{l}</button>)}
        </div>
        {t === 'general' && <General />}
        {t === 'segments' && <Segments />}
        {t === 'champs' && <Fields />}
        {t === 'conformite' && <Compliance />}
        {t === 'donnees' && <Data />}
        {t === 'demo' && <Demo />}
        {t === 'commandes' && <Commands />}
      </div>
    </>
  );
}

function General() {
  const real = workspaces.value.find(w => !w.is_demo);
  const demo = workspaces.value.find(w => w.is_demo);
  return (
    <div class="col gap-4">
      <div class="card card-b col gap-3">
        <h2>Espace de travail</h2>
        <div class="row wrap">
          <label class="check"><input type="checkbox" checked={isDemo.value} onChange={e => selectWs(((e.target as HTMLInputElement).checked ? demo : real)?.id ?? null)} />
            <span><b>Mode démo</b> : données fictives, isolées de tes vraies données</span></label>
        </div>
        <p class="small muted">Espace actif : <b>{currentWs.value?.name}</b>. Le bandeau violet « MODE DÉMO » reste affiché tant que la démo est active.</p>
      </div>
      <div class="card card-b col gap-3">
        <h2>Apparence</h2>
        <div class="btn-group">
          {([['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']] as const).map(([k, l]) => (
            <button key={k} class="btn" aria-pressed={themePref.value === k} onClick={() => setTheme(k)}><Icon name={k === 'dark' ? 'moon' : 'sun'} size={15} />{l}</button>
          ))}
        </div>
        <p class="small muted">Raccourcis sur ordinateur : <b>N</b> nouveau contact, <b>/</b> rechercher.</p>
      </div>
      <div class="card card-b col gap-3">
        <h2>Compte</h2>
        <p class="small">{session.value?.user.email}</p>
        <div class="row wrap">
          <button class="btn" onClick={async () => { await clearCache(); toast('Cache local vidé'); }}>Vider le cache hors ligne</button>
          <button class="btn danger" onClick={async () => { await clearCache(); await sb.auth.signOut(); location.hash = ''; }}><Icon name="logout" size={15} />Se déconnecter</button>
        </div>
      </div>
    </div>
  );
}

function Segments() {
  const [edit, setEdit] = useState<Partial<Segment> | null>(null);
  const [filterFor, setFilterFor] = useState<Partial<Segment> | null>(null);
  const list = [...segments.value].sort((a, b) => a.position - b.position);
  const groups = new Map<string, Segment[]>();
  list.forEach(s => { const g = s.group_name || 'Autres'; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(s); });

  async function save(s: Partial<Segment>) {
    try {
      const v = { name: s.name!.trim(), group_name: s.group_name?.trim() || null, default_frequency: s.default_frequency ?? 'none', kind: s.kind ?? 'static', filter: s.kind === 'dynamic' ? s.filter ?? {} : null };
      if (s.id) check(await sb.from('segments').update(v).eq('id', s.id));
      else check(await sb.from('segments').insert({ ...v, workspace_id: wsId(), position: list.length * 10 + 100 }));
      await loadWorkspaceMeta();
      setEdit(null);
      toast('Segment enregistré', 'success');
    } catch (e) { fail(e); }
  }
  async function archive(s: Segment) {
    if (!confirm(`${s.archived_at ? 'Réactiver' : 'Archiver'} le segment « ${s.name} » ? Les contacts ne sont pas touchés.`)) return;
    try { check(await sb.from('segments').update({ archived_at: s.archived_at ? null : new Date().toISOString() }).eq('id', s.id)); await loadWorkspaceMeta(); } catch (e) { fail(e); }
  }
  return (
    <div class="col gap-4">
      <div class="row"><p class="small muted grow">Un contact peut appartenir à plusieurs segments. La fréquence par défaut règle les prises de nouvelles ; la plus fréquente l’emporte, et un lien de force 5 passe en mensuelle.</p>
        <button class="btn" onClick={() => setEdit({ kind: 'dynamic', filter: {}, default_frequency: 'none', name: '', group_name: 'Listes dynamiques' })}>Liste dynamique</button>
        <button class="btn primary" onClick={() => setEdit({ kind: 'static', default_frequency: 'none', name: '', group_name: '' })}><Icon name="plus" size={15} />Segment</button></div>
      {[...groups.entries()].map(([g, segs]) => (
        <div key={g} class="card">
          <div class="card-h"><h3>{g}</h3></div>
          <table class="simple"><tbody>
            {segs.map(s => (
              <tr key={s.id} style={s.archived_at ? { opacity: 0.5 } : undefined}>
                <td class="strong">{s.name}{s.kind === 'dynamic' && <span class="chip" style={{ marginLeft: '6px' }}>dynamique</span>}</td>
                <td>{lbl(FREQUENCY, s.default_frequency)}</td>
                <td style={{ textAlign: 'right' }} class="nowrap">
                  <button class="btn sm ghost" onClick={() => setEdit(s)}>Modifier</button>
                  <button class="btn sm ghost" onClick={() => archive(s)}>{s.archived_at ? 'Réactiver' : 'Archiver'}</button>
                </td>
              </tr>
            ))}
          </tbody></table>
        </div>
      ))}
      {edit && !filterFor && (
        <Modal title={edit.id ? 'Modifier le segment' : edit.kind === 'dynamic' ? 'Nouvelle liste dynamique' : 'Nouveau segment'} onClose={() => setEdit(null)} footer={<>
          <button class="btn" onClick={() => setEdit(null)}>Annuler</button>
          <button class="btn primary" disabled={!edit.name?.trim()} onClick={() => save(edit)}>Enregistrer</button></>}>
          <Field label="Nom"><input class="input" value={edit.name ?? ''} onInput={e => setEdit({ ...edit, name: (e.target as HTMLInputElement).value })} /></Field>
          <Field label="Groupe"><input class="input" list="seg-groups" value={edit.group_name ?? ''} onInput={e => setEdit({ ...edit, group_name: (e.target as HTMLInputElement).value })} /></Field>
          <datalist id="seg-groups">{[...groups.keys()].map(g => <option key={g} value={g} />)}</datalist>
          <Field label="Prise de nouvelles par défaut"><Select value={edit.default_frequency ?? 'none'} options={FREQUENCY} onChange={v => setEdit({ ...edit, default_frequency: v })} /></Field>
          {edit.kind === 'dynamic' && (
            <div class="panel col"><span class="small">Une liste dynamique est un filtre enregistré : elle se met à jour toute seule.</span>
              <button class="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setFilterFor(edit)}><Icon name="filter" size={14} />Définir le filtre ({Object.values(edit.filter ?? {}).filter(v => Array.isArray(v) ? v.length : v).length} critère(s))</button></div>
          )}
        </Modal>
      )}
      {filterFor && <FilterPanel object="people" value={filterFor.filter ?? {}} onClose={() => setFilterFor(null)} onApply={(f: Filters) => { setEdit({ ...filterFor, filter: f }); setFilterFor(null); }} />}
    </div>
  );
}

function Fields() {
  const [edit, setEdit] = useState<Partial<CustomField> | null>(null);
  const [opts, setOpts] = useState('');
  async function save() {
    if (!edit) return;
    try {
      const key = edit.key || (edit.label ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
      const v = { label: edit.label!.trim(), type: edit.type ?? 'text', options: edit.type === 'list' ? opts.split(',').map(s => s.trim()).filter(Boolean) : [] };
      if (edit.id) check(await sb.from('custom_field_defs').update(v).eq('id', edit.id));
      else check(await sb.from('custom_field_defs').insert({ ...v, key, object: edit.object ?? 'people', workspace_id: wsId(), position: customFields.value.length }));
      await loadWorkspaceMeta();
      setEdit(null);
    } catch (e) { fail(e); }
  }
  return (
    <div class="col gap-4">
      <div class="row"><p class="small muted grow">Champs à toi, sur les personnes ou les organisations. Ils apparaissent sur la fiche, dans les colonnes du tableau et, pour les listes, dans le kanban.</p>
        <button class="btn primary" onClick={() => { setEdit({ object: 'people', type: 'text', label: '' }); setOpts(''); }}><Icon name="plus" size={15} />Champ</button></div>
      <div class="card">
        {customFields.value.length === 0 ? <p class="card-b muted">Aucun champ personnalisé.</p> : (
          <table class="simple"><thead><tr><th>Libellé</th><th>Objet</th><th>Type</th><th></th></tr></thead><tbody>
            {customFields.value.map(f => (
              <tr key={f.id} style={f.archived_at ? { opacity: 0.5 } : undefined}>
                <td class="strong">{f.label}</td><td>{f.object === 'people' ? 'Personnes' : 'Organisations'}</td>
                <td>{({ text: 'Texte', number: 'Nombre', date: 'Date', list: 'Liste', checkbox: 'Case', link: 'Lien' })[f.type]}{f.type === 'list' && <span class="xs muted"> ({f.options.join(', ')})</span>}</td>
                <td style={{ textAlign: 'right' }} class="nowrap">
                  <button class="btn sm ghost" onClick={() => { setEdit(f); setOpts(f.options.join(', ')); }}>Modifier</button>
                  <button class="btn sm ghost" onClick={async () => { check(await sb.from('custom_field_defs').update({ archived_at: f.archived_at ? null : new Date().toISOString() }).eq('id', f.id)); await loadWorkspaceMeta(); }}>{f.archived_at ? 'Réactiver' : 'Archiver'}</button>
                </td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      {edit && (
        <Modal title={edit.id ? 'Modifier le champ' : 'Nouveau champ'} onClose={() => setEdit(null)} footer={<><button class="btn" onClick={() => setEdit(null)}>Annuler</button><button class="btn primary" disabled={!edit.label?.trim()} onClick={save}>Enregistrer</button></>}>
          <Field label="Libellé"><input class="input" value={edit.label ?? ''} onInput={e => setEdit({ ...edit, label: (e.target as HTMLInputElement).value })} /></Field>
          {!edit.id && <Field label="Sur"><Select value={edit.object ?? 'people'} options={{ people: 'Personnes', organizations: 'Organisations' }} onChange={v => setEdit({ ...edit, object: v as CustomField['object'] })} /></Field>}
          <Field label="Type"><Select value={edit.type ?? 'text'} options={{ text: 'Texte', number: 'Nombre', date: 'Date', list: 'Liste de choix', checkbox: 'Case à cocher', link: 'Lien' }} onChange={v => setEdit({ ...edit, type: v as CustomField['type'] })} /></Field>
          {edit.type === 'list' && <Field label="Choix (séparés par des virgules)"><input class="input" value={opts} onInput={e => setOpts((e.target as HTMLInputElement).value)} /></Field>}
        </Modal>
      )}
    </div>
  );
}

type Rule = { id: string; country: string; b2b_email_optout: boolean; notes: string | null };
function Compliance() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [seg, setSeg] = useState('');
  const [sim, setSim] = useState<{ status: string; n: number }[] | null>(null);
  const [newC, setNewC] = useState('');
  async function load() { const r = await sb.from('country_rules').select('*').eq('workspace_id', wsId()).order('country'); setRules((r.data ?? []) as Rule[]); }
  useEffect(() => { void load(); }, []);
  async function simulate() {
    try { setSim(check(await sb.rpc('simulate_audience', { ws: wsId(), seg: seg || null })) as { status: string; n: number }[]); } catch (e) { fail(e); }
  }
  async function upd(r: Rule, v: Partial<Rule>) { try { check(await sb.from('country_rules').update(v).eq('id', r.id)); void load(); } catch (e) { fail(e); } }
  const total = (sim ?? []).reduce((a, b) => a + Number(b.n), 0);
  return (
    <div class="col gap-4">
      <div class="notice info"><Icon name="shield" /><span>Garde-fous techniques, pas un conseil juridique : à faire valider avant la première campagne.</span></div>
      <div class="card">
        <div class="card-h"><h3>Règles par pays (e-mail de prospection)</h3></div>
        <table class="simple"><thead><tr><th>Pays</th><th>B2B sans consentement</th><th>Notes</th></tr></thead><tbody>
          {rules.map(r => (
            <tr key={r.id}>
              <td class="strong nowrap">{r.country === '*' ? 'Autres pays (défaut)' : lbl(COUNTRIES, r.country)}</td>
              <td><label class="check"><input type="checkbox" checked={r.b2b_email_optout} onChange={e => upd(r, { b2b_email_optout: (e.target as HTMLInputElement).checked })} />{r.b2b_email_optout ? 'Autorisé (intérêt légitime + opposition)' : 'Consentement requis'}</label></td>
              <td class="small muted">{r.notes}</td>
            </tr>
          ))}
        </tbody></table>
        <div class="card-b row">
          <Select value={newC} empty="Ajouter un pays…" options={Object.entries(COUNTRIES).filter(([k]) => !rules.some(r => r.country === k))} onChange={setNewC} />
          <button class="btn" disabled={!newC} onClick={async () => { try { check(await sb.from('country_rules').insert({ workspace_id: wsId(), country: newC, b2b_email_optout: false })); setNewC(''); void load(); } catch (e) { fail(e); } }}>Ajouter</button>
        </div>
      </div>
      <div class="card card-b col gap-3">
        <h2>Simulateur d’audience</h2>
        <p class="small muted">Montre qui entrerait dans une campagne e-mail selon les bases légales, les oppositions et les règles par pays. Rien n’est envoyé (les campagnes arrivent au bloc 4).</p>
        <div class="row">
          <Select value={seg} empty="Tous les contacts" options={segments.value.filter(s => s.kind === 'static' && !s.archived_at).map(s => [s.id, s.name] as [string, string])} onChange={setSeg} />
          <button class="btn primary" onClick={simulate}>Simuler</button>
        </div>
        {sim && (
          <table class="simple" data-testid="audience"><tbody>
            {sim.map(s => <tr key={s.status}><td>{lbl(AUDIENCE_STATUS, s.status)}</td><td class="strong" style={{ textAlign: 'right' }}>{Number(s.n).toLocaleString('fr-FR')}</td></tr>)}
            <tr><td class="muted">Total</td><td style={{ textAlign: 'right' }}>{total.toLocaleString('fr-FR')}</td></tr>
          </tbody></table>
        )}
      </div>
      <div class="card card-b small col">
        <h2>Registre d’opposition</h2>
        <p class="muted">Toute opposition est datée et bloque tout message. Après un effacement, seule une empreinte (SHA-256) de l’e-mail est gardée : un nouvel import de la même adresse est bloqué.</p>
        <a href="#/contacts">Voir les oppositions : filtre « Opposition » dans Contacts</a>
      </div>
    </div>
  );
}

function Data() {
  const [busy, setBusy] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  const days = lastBackupDays(wsId());
  async function run(kind: 'json' | 'xlsx') {
    setBusy(kind);
    try {
      if (kind === 'json') await exportJson(wsId(), currentWs.value!.name, isDemo.value);
      else await exportXlsx(await buildBackup(wsId(), currentWs.value!.name, isDemo.value));
      toast('Export prêt', 'success');
    } catch (e) { fail(e); } finally { setBusy(null); }
  }
  async function restore(f: File) {
    try {
      const b = JSON.parse(await f.text()) as Backup;
      const n = Object.values(b.tables ?? {}).reduce((a, t) => a + t.length, 0);
      if (!confirm(`Restaurer « ${f.name} » (${n} lignes, exporté le ${fmtDate(b.exported_at)}) dans l’espace « ${currentWs.value?.name} » ? L’espace doit être vide.`)) return;
      setBusy('restore');
      await restoreBackup(wsId(), b, (_m, p) => setPct(p));
      await loadWorkspaceMeta();
      toast('Restauration terminée', 'success');
      bump();
    } catch (e) { fail(e); } finally { setBusy(null); setPct(0); }
  }
  return (
    <div class="col gap-4">
      {days !== null && days > 7 && <div class="notice warning"><Icon name="clock" />Dernier export manuel il y a {days} jours.</div>}
      <div class="card card-b col gap-3">
        <h2>Tout exporter</h2>
        <p class="small muted">JSON : sauvegarde complète pour restaurer. Excel : lecture (personnes, organisations, interactions, tâches, segments).</p>
        <div class="row wrap">
          <button class="btn primary" disabled={Boolean(busy)} onClick={() => run('json')}>{busy === 'json' ? <Spinner /> : <Icon name="download" size={15} />}Sauvegarde JSON</button>
          <button class="btn" disabled={Boolean(busy)} onClick={() => run('xlsx')}>{busy === 'xlsx' ? <Spinner /> : <Icon name="download" size={15} />}Fichier Excel</button>
        </div>
      </div>
      <div class="card card-b col gap-3">
        <h2>Importer une sauvegarde</h2>
        <p class="small muted">Restaure un fichier JSON de Rete dans un espace vide (par exemple la démo réinitialisée, ou un nouvel espace). Pour des contacts venant d’un autre outil, utilise l’écran Import.</p>
        <label class="btn" style={{ alignSelf: 'flex-start' }}><Icon name="upload" size={15} />Choisir un fichier JSON
          <input type="file" accept=".json,application/json" class="sr-only" onChange={e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void restore(f); }} /></label>
        {busy === 'restore' && <div class="progress"><div style={{ width: pct + '%' }} /></div>}
      </div>
      <div class="card card-b col gap-2">
        <h2>Sauvegarde automatique</h2>
        <p class="small muted">Chaque nuit, une tâche GitHub exporte toute la base, la chiffre avec ta phrase secrète et la dépose dans un dépôt privé (30 jours gardés, plus une copie par mois pendant un an). Mise en place : voir le README, section « Sauvegarde automatique ».</p>
      </div>
    </div>
  );
}

function Demo() {
  const [busy, setBusy] = useState('');
  const demo = workspaces.value.find(w => w.is_demo);
  async function reset() {
    if (!demo) return;
    if (!isDemo.value) selectWs(demo.id);
    if (!confirm('Réinitialiser la démo ? Toutes les données fictives sont remplacées par 200 contacts neufs. Tes vraies données ne sont pas touchées.')) return;
    try {
      const r = await seedDemo(demo.id, m => setBusy(m));
      await loadWorkspaceMeta();
      toast(`Démo prête : ${r.people} contacts, ${r.orgs} organisations`, 'success');
      bump();
    } catch (e) { fail(e); } finally { setBusy(''); }
  }
  return (
    <div class="col gap-4">
      <div class="card card-b col gap-3">
        <h2>Données de démonstration</h2>
        <p class="small muted">Un espace « Démo » séparé, avec 200 contacts fictifs (FR, IT, EN) répartis dans tous les segments. Les règles d’accès isolent cet espace de ton espace réel.</p>
        <div class="row wrap">
          {!isDemo.value && <button class="btn" onClick={() => demo && selectWs(demo.id)}>Passer en mode démo</button>}
          {isDemo.value && <button class="btn" onClick={() => selectWs(workspaces.value.find(w => !w.is_demo)?.id ?? null)}>Revenir à mes données</button>}
          <button class="btn primary" disabled={Boolean(busy)} onClick={reset}>{busy ? <><Spinner />{busy}</> : 'Réinitialiser la démo'}</button>
        </div>
      </div>
      <div class="card card-b col gap-3">
        <h2>Fichier d’essai pour l’import</h2>
        <p class="small muted">CSV fictif de 5 000 lignes avec environ 10 % de doublons volontaires (même e-mail, même téléphone écrit autrement, même nom dans la même entreprise).</p>
        <button class="btn" style={{ alignSelf: 'flex-start' }} onClick={() => download('essai_import_5000.csv', new Blob([testCsv(5000)], { type: 'text/csv' }))}><Icon name="download" size={15} />Télécharger le CSV d’essai</button>
      </div>
    </div>
  );
}

type Cmd = { id: string; type: string; status: string; created_at: string; updated_at: string; person_id: string | null; people: { full_name: string } | null };
function Commands() {
  const [list, setList] = useState<Cmd[] | null>(null);
  useEffect(() => {
    void sb.from('commands').select('id,type,status,created_at,updated_at,person_id, people(full_name)').eq('workspace_id', wsId()).order('created_at', { ascending: false }).limit(200)
      .then(r => setList((r.data ?? []) as unknown as Cmd[]));
  }, [dataVersion.value]);
  async function setStatus(c: Cmd, status: string) { try { check(await sb.from('commands').update({ status }).eq('id', c.id)); bump(); } catch (e) { fail(e); } }
  return (
    <div class="col gap-4">
      <div class="panel small">Pour faire traiter les commandes « à traiter », écris dans une conversation Claude : <b>« Traite les commandes Rete »</b>. La skill de traitement arrive au bloc 3.</div>
      <div class="card">
        {!list ? <div class="card-b"><Spinner /></div> : list.length === 0 ? <p class="card-b muted">Aucune commande.</p> : (
          <table class="simple"><thead><tr><th>Date</th><th>Type</th><th>Fiche</th><th>Statut</th><th></th></tr></thead><tbody>
            {list.map(c => (
              <tr key={c.id}>
                <td class="nowrap">{relDays(c.created_at)}</td><td>{lbl(COMMAND_TYPES, c.type)}</td>
                <td>{c.person_id ? <a href={'#/p/' + c.person_id}>{c.people?.full_name}</a> : '—'}</td>
                <td><span class={'chip ' + (c.status === 'prete' ? 'accent' : '')}>{c.status.replace('_', ' ')}</span></td>
                <td class="nowrap" style={{ textAlign: 'right' }}>
                  {c.status === 'prete' && <button class="btn sm" onClick={() => setStatus(c, 'verifiee')}>Vérifiée</button>}
                  {c.status === 'a_traiter' && <button class="btn sm ghost" onClick={() => setStatus(c, 'annulee')}>Annuler</button>}
                </td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
    </div>
  );
}
