import { useEffect, useState } from 'preact/hooks';
import { sb, check } from '../lib/supabase';
import { wsId, segments, activeSegments, fail, toast, bump, dataVersion } from '../lib/store';
import {
  readFile, guessMapping, sourceKey, toIncoming, loadExistingIndex, buildPlan, runImport, TARGETS,
  type Sheet, type Plan, type Decision,
} from '../lib/importer';
import { LEGAL_BASES, COUNTRIES, lbl } from '../lib/labels';
import { fmtDate } from '../lib/norm';
import { Icon, Select, Field, ChipSelect, Spinner, Empty } from '../ui/kit';
import { go } from '../lib/router';

type Batch = { id: string; file_name: string; source_label: string; legal_basis: string; created_count: number; merged_count: number; skipped_count: number; row_count: number; status: string; created_at: string; archived_at: string | null };

export function ImportScreen() {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [sourceLabel, setSourceLabel] = useState('');
  const [legalBasis, setLegalBasis] = useState('');
  const [defaultCountry, setDefaultCountry] = useState('FR');
  const [extraSegs, setExtraSegs] = useState<string[]>([]);
  const [remembered, setRemembered] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const [report, setReport] = useState<Awaited<ReturnType<typeof runImport>> | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [, force] = useState(0);

  async function loadBatches() {
    const r = await sb.from('import_batches').select('*').eq('workspace_id', wsId()).order('created_at', { ascending: false }).limit(50);
    setBatches((r.data ?? []) as Batch[]);
  }
  useEffect(() => { void loadBatches(); }, [dataVersion.value]);

  async function onFile(f: File) {
    try {
      setProgress({ msg: 'Lecture du fichier', pct: 0 });
      const s = await readFile(f);
      if (!s.rows.length) throw new Error('Aucune ligne lisible dans ce fichier.');
      setSheet(s);
      const saved = await sb.from('import_mappings').select('mapping').eq('workspace_id', wsId()).eq('source_key', sourceKey(s.headers)).maybeSingle();
      if (saved.data?.mapping?.mapping?.length === s.headers.length) {
        const m = saved.data.mapping;
        setMapping(m.mapping); setSourceLabel(m.sourceLabel ?? ''); setLegalBasis(m.legalBasis ?? ''); setDefaultCountry(m.defaultCountry ?? 'FR');
        setRemembered(true);
      } else {
        setMapping(guessMapping(s.headers, s.rows));
        setRemembered(false);
        setSourceLabel(/connections/i.test(f.name) ? 'LinkedIn' : s.kind === 'vcf' ? 'Contacts iPhone (vCard)' : /google|contacts/i.test(f.name) ? 'Google Contacts' : f.name.replace(/\.[^.]+$/, ''));
      }
      setStep(2);
    } catch (e) { fail(e); } finally { setProgress(null); }
  }

  async function analyse() {
    if (!sheet) return;
    try {
      setProgress({ msg: 'Lecture des fiches existantes', pct: 5 });
      const { items, invalid } = toIncoming(sheet, mapping, segments.value, defaultCountry, sourceLabel);
      const existing = await loadExistingIndex(wsId(), n => setProgress({ msg: `Lecture des fiches existantes (${n})`, pct: 10 }));
      setProgress({ msg: 'Recherche des doublons', pct: 50 });
      const p = await buildPlan(wsId(), items, invalid, existing);
      setPlan(p);
      setStep(3);
    } catch (e) { fail(e); } finally { setProgress(null); }
  }

  async function run() {
    if (!plan || !sheet) return;
    try {
      setProgress({ msg: 'Démarrage', pct: 0 });
      const r = await runImport(plan, { ws: wsId(), fileName: sheet.fileName, sourceLabel, legalBasis, mapping, headers: sheet.headers, defaultCountry, extraSegments: extraSegs }, (msg, pct) => setProgress({ msg, pct }));
      setReport(r);
      setStep(4);
      bump();
    } catch (e) { fail(e); } finally { setProgress(null); }
  }

  async function archive(b: Batch) {
    if (!confirm(`Archiver le lot « ${b.file_name} » ? Les ${b.created_count} fiche(s) créée(s) par ce lot passent en archive. Les fusions faites dans des fiches existantes restent.`)) return;
    try { const n = check(await sb.rpc('archive_import_batch', { bid: b.id })); toast(`${n} fiche(s) archivée(s)`, 'success'); bump(); }
    catch (e) { fail(e); }
  }

  function reset() { setStep(1); setSheet(null); setPlan(null); setReport(null); setExtraSegs([]); }

  const dups = plan ? [...plan.matches.entries()] : [];
  const setAll = (d: Decision, kind?: string) => { if (!plan) return; for (const [i, m] of plan.matches) if (!kind || m.kind === kind) plan.decisions.set(i, d); force(x => x + 1); };
  const counts = plan ? {
    newOnes: plan.items.length - plan.matches.size - plan.suppressed.length,
    certain: dups.filter(([, m]) => m.kind === 'certain').length,
    probable: dups.filter(([, m]) => m.kind === 'probable').length,
  } : null;
  const mappedName = mapping.some(m => ['first_name', 'last_name', 'full_name', 'email', 'email_pro', 'email_perso'].includes(m));

  return (
    <>
      <div class="topbar"><h1>Import</h1></div>
      <div class="content narrow">
        <div class="steps">
          {['Fichier', 'Colonnes et source', 'Doublons', 'Résultat'].map((s, i) => <span key={s} class={step === i + 1 ? 'on' : ''}>{i + 1}. {s}</span>)}
        </div>

        {progress && (
          <div class="card card-b col" style={{ marginBottom: '16px' }} role="status">
            <div class="row"><Spinner /><span class="strong">{progress.msg}</span><span class="spacer" /><span class="small muted">{progress.pct} %</span></div>
            <div class="progress"><div style={{ width: progress.pct + '%' }} /></div>
          </div>
        )}

        {step === 1 && (
          <div class="card card-b col gap-4">
            <label class="panel col" style={{ alignItems: 'center', padding: '36px', cursor: 'pointer', textAlign: 'center' }}>
              <Icon name="upload" size={30} />
              <span class="strong">Choisir un fichier</span>
              <span class="small muted">CSV, Excel (.xlsx), vCard (.vcf), export Google Contacts ou LinkedIn (Connections.csv)</span>
              <input type="file" class="sr-only" accept=".csv,.tsv,.txt,.xlsx,.xls,.vcf,.vcard" onChange={e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void onFile(f); }} />
            </label>
            <div class="small muted col">
              <span><b>Google Contacts</b> : contacts.google.com, Exporter, « CSV Google ». Les personnes avec qui tu as échangé par mail sont dans « Autres contacts ».</span>
              <span><b>iPhone</b> : icloud.com/contacts, tout sélectionner, Exporter une vCard.</span>
              <span><b>LinkedIn</b> : Préférences, Confidentialité des données, Obtenir une copie, « Relations ».</span>
            </div>
          </div>
        )}

        {step === 2 && sheet && (
          <div class="col gap-4">
            <div class="card card-b col gap-3">
              <div class="row wrap"><b>{sheet.fileName}</b><span class="badge">{sheet.rows.length.toLocaleString('fr-FR')} lignes</span>
                {remembered && <span class="chip success">Correspondance mémorisée reprise</span>}</div>
              <div class="grid-2">
                <Field label="Source déclarée" hint="Où ces contacts ont été obtenus"><input class="input" value={sourceLabel} onInput={e => setSourceLabel((e.target as HTMLInputElement).value)} /></Field>
                <Field label="Base légale déclarée" hint="Appliquée à toutes les fiches du lot, modifiable fiche par fiche">
                  <Select value={legalBasis} empty="Choisir…" options={LEGAL_BASES} onChange={setLegalBasis} />
                </Field>
                <Field label="Pays par défaut des numéros" hint="Pour les numéros sans indicatif (+33, +39…)"><Select value={defaultCountry} options={COUNTRIES} onChange={setDefaultCountry} /></Field>
              </div>
              <div class="col"><span class="label">Ajouter toutes les fiches à ces segments (facultatif)</span>
                <ChipSelect options={activeSegments.value.filter(s => s.kind === 'static').map(s => [s.id, s.name] as [string, string])} value={extraSegs} onChange={setExtraSegs} />
              </div>
            </div>
            <div class="card">
              <div class="card-h"><h3>Correspondance des colonnes</h3></div>
              <div style={{ overflowX: 'auto' }}>
                <table class="simple">
                  <thead><tr><th>Colonne du fichier</th><th>Exemples</th><th>Champ Rete</th></tr></thead>
                  <tbody>
                    {sheet.headers.map((h, i) => (
                      <tr key={i}>
                        <td class="strong">{h}</td>
                        <td class="mapping-preview ellipsis">{sheet.rows.slice(0, 3).map(r => r[i]).filter(Boolean).join(' · ') || '—'}</td>
                        <td style={{ minWidth: '200px' }}><Select value={mapping[i]} options={TARGETS} label={'Champ pour ' + h} onChange={v => setMapping(m => m.map((x, k) => k === i ? v : x))} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div class="row">
              <button class="btn" onClick={reset}>Changer de fichier</button>
              <span class="spacer" />
              {!mappedName && <span class="small muted">Associe au moins un nom ou un e-mail.</span>}
              <button class="btn primary" disabled={!mappedName || !legalBasis || !sourceLabel.trim() || Boolean(progress)} onClick={analyse}>Analyser les doublons</button>
            </div>
          </div>
        )}

        {step === 3 && plan && counts && (
          <div class="col gap-4">
            <div class="stats card">
              <div class="stat"><b>{counts.newOnes.toLocaleString('fr-FR')}</b><span class="small muted">nouvelles fiches</span></div>
              <div class="stat"><b>{counts.certain}</b><span class="small muted">doublons certains</span></div>
              <div class="stat"><b>{counts.probable}</b><span class="small muted">doublons probables</span></div>
              <div class="stat"><b>{plan.suppressed.length}</b><span class="small muted">bloquées (opposition)</span></div>
              <div class="stat"><b>{plan.invalid.length}</b><span class="small muted">lignes vides ignorées</span></div>
            </div>
            {plan.suppressed.length > 0 && <div class="notice info"><Icon name="shield" />{plan.suppressed.length} ligne(s) portent un e-mail du registre d’opposition : elles ne seront pas importées.</div>}
            {dups.length > 0 && (
              <div class="card">
                <div class="card-h"><h3 class="grow">Doublons à trancher</h3>
                  <button class="btn sm" onClick={() => setAll('merge', 'certain')}>Fusionner les certains</button>
                  <button class="btn sm" onClick={() => setAll('merge')}>Tout fusionner</button>
                  <button class="btn sm" onClick={() => setAll('skip')}>Tout ignorer</button>
                </div>
                <div style={{ maxHeight: '420px', overflowY: 'auto' }}>
                  <table class="simple">
                    <thead><tr><th>Ligne</th><th>Dans le fichier</th><th>Fiche existante</th><th>Raison</th><th>Choix</th></tr></thead>
                    <tbody>
                      {dups.slice(0, 500).map(([i, m]) => {
                        const it = plan.items[i];
                        const d = plan.decisions.get(i)!;
                        return (
                          <tr key={i}>
                            <td>{it.row}</td>
                            <td><b>{it.first_name} {it.last_name}</b><div class="xs muted">{[it.org_name, it.city, it.emails[0]].filter(Boolean).join(' · ')}</div></td>
                            <td>{m.targetName}{m.targetIsNew && <div class="xs muted">(même fichier)</div>}</td>
                            <td><span class={'chip ' + (m.kind === 'certain' ? 'accent' : 'warning')}>{m.kind}</span><div class="xs muted">{m.reason}</div></td>
                            <td>
                              <div class="btn-group">
                                {(['merge', 'keep', 'skip'] as Decision[]).map(x => (
                                  <button key={x} class="btn sm" aria-pressed={d === x} onClick={() => { plan.decisions.set(i, x); force(n => n + 1); }}>
                                    {x === 'merge' ? 'Fusionner' : x === 'keep' ? 'Garder les deux' : 'Ignorer'}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {dups.length > 500 && <p class="small muted card-b">Les {dups.length - 500} autres doublons suivent les boutons « Tout fusionner » ou « Tout ignorer » (certains fusionnés, probables gardés par défaut).</p>}
                </div>
              </div>
            )}
            <p class="small muted">La fusion est sans perte : les champs vides sont complétés, les coordonnées nouvelles ajoutées, et toute valeur différente est gardée dans l’historique de la fiche.</p>
            <div class="row">
              <button class="btn" onClick={() => setStep(2)}>Retour</button>
              <span class="spacer" />
              <button class="btn primary" disabled={Boolean(progress)} onClick={run}>Importer</button>
            </div>
          </div>
        )}

        {step === 4 && report && (
          <div class="card card-b col gap-3">
            <div class="notice success"><Icon name="check" />Import terminé.</div>
            <dl class="kv">
              <dt>Fiches créées</dt><dd>{report.created.toLocaleString('fr-FR')}</dd>
              <dt>Fusions</dt><dd>{report.merged.toLocaleString('fr-FR')}</dd>
              <dt>Ignorées</dt><dd>{report.skipped.toLocaleString('fr-FR')} (dont {report.suppressed} par opposition, {report.invalid} lignes vides)</dd>
              <dt>Organisations créées</dt><dd>{report.orgsCreated.toLocaleString('fr-FR')}</dd>
            </dl>
            <div class="row wrap">
              <button class="btn primary" onClick={() => go('contacts?lot=' + report.batchId)}>Voir les fiches du lot</button>
              <button class="btn" onClick={reset}>Nouvel import</button>
            </div>
            <p class="small muted">Pour classer ce lot en segments (par domaine d’e-mail, fonction, organisation), tu pourras le commander à Claude (bloc 3).</p>
          </div>
        )}

        <div class="section-title mt-4"><h2>Lots d’import</h2></div>
        {batches.length === 0 ? <div class="card"><Empty icon="import" title="Aucun lot pour l’instant" /></div> : (
          <div class="card" style={{ overflowX: 'auto' }}>
            <table class="simple">
              <thead><tr><th>Date</th><th>Fichier</th><th>Source</th><th>Base légale</th><th>Créées</th><th>Fusions</th><th>Ignorées</th><th></th></tr></thead>
              <tbody>
                {batches.map(b => (
                  <tr key={b.id}>
                    <td class="nowrap">{fmtDate(b.created_at)}</td>
                    <td>{b.file_name}{b.status === 'archive' && <span class="chip warning" style={{ marginLeft: '6px' }}>archivé</span>}{b.status === 'en_cours' && <span class="chip" style={{ marginLeft: '6px' }}>interrompu</span>}</td>
                    <td>{b.source_label}</td>
                    <td>{lbl(LEGAL_BASES, b.legal_basis)}</td>
                    <td>{b.created_count}</td><td>{b.merged_count}</td><td>{b.skipped_count}</td>
                    <td class="nowrap">
                      <button class="btn sm ghost" onClick={() => go('contacts?lot=' + b.id)}>Voir</button>
                      {b.status !== 'archive' && <button class="btn sm" onClick={() => archive(b)}>Archiver le lot</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
