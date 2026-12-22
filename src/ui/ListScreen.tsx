// Écran de liste partagé (personnes et organisations) : tableau type tableur, kanban, vues enregistrées, lot.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { sb, check } from '../lib/supabase';
import { wsId, views, customFields, dataVersion, fail, toast, bump, activeSegments, loadWorkspaceMeta } from '../lib/store';
import type { Filters, SavedView } from '../lib/types';
import { peopleQuery, orgQuery, allIds, countActiveFilters } from '../lib/query';
import { route, go } from '../lib/router';
import { uuid } from '../lib/norm';
import { exportRowsXlsx } from '../lib/exporter';
import { LIFECYCLE, FREQUENCY, LANGUAGES, COUNTRIES, ORG_TYPES, lbl } from '../lib/labels';
import { Icon, Menu, Modal, Spinner, Empty, Avatar, Strength } from './kit';
import { FilterPanel } from './FilterPanel';
import type { Col } from './columns';

const PAGE = 100;

type Props<T> = {
  object: 'people' | 'organizations';
  title: string;
  columns: Col<T>[];
  defaultColumns: string[];
  defaultSort: { field: string; dir: 'asc' | 'desc' };
};

type KanbanField = { key: string; label: string; values: [string, string][]; db: string; custom?: string };

export function ListScreen<T extends { id: string; custom: Record<string, unknown> }>(props: Props<T>) {
  const { object } = props;
  const myViews = views.value.filter(v => v.object === object && !v.archived_at);
  const initial = myViews[0];
  const [viewId, setViewId] = useState<string | null>(initial?.id ?? null);
  const [filters, setFilters] = useState<Filters>(initial?.filters ?? {});
  const [columns, setColumns] = useState<string[]>(initial?.columns?.length ? initial.columns : props.defaultColumns);
  const [sort, setSort] = useState(initial?.sort ?? props.defaultSort);
  const [mode, setMode] = useState<'table' | 'kanban'>(initial?.mode ?? 'table');
  const [kanbanField, setKanbanField] = useState<string>(initial?.kanban_field ?? (object === 'people' ? 'lifecycle' : 'type'));
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [ms, setMs] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allSelected, setAllSelected] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [saveAs, setSaveAs] = useState(false);
  const [bulk, setBulk] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const reqId = useRef(0);

  // Lien direct depuis Aujourd'hui (filtre de conservation) et raccourci « / ».
  useEffect(() => {
    const q = route.value.query;
    if (q.get('filtre') === 'retention') setFilters({ roles: ['prospect'], lastInteraction: 'gt1095' });
    if (q.get('focus')) searchRef.current?.focus();
    const lot = q.get('lot');
    if (lot) setFilters({ importBatch: lot });
  }, []);

  const colMap = useMemo(() => new Map(props.columns.map(c => [c.key, c])), [props.columns]);
  const visible = columns.map(k => colMap.get(k)).filter(Boolean) as Col<T>[];

  function buildQuery(select?: string, count = true) {
    const ws = wsId();
    return object === 'people' ? peopleQuery(ws, filters, search, select, count) : orgQuery(ws, filters, search, select ?? '*', count);
  }

  async function load(append = false) {
    const id = ++reqId.current;
    setLoading(true);
    const t0 = performance.now();
    try {
      const sortCol = colMap.get(sort.field)?.sort ?? sort.field;
      const from = append ? rows.length : 0;
      const r = await buildQuery().order(sortCol, { ascending: sort.dir === 'asc', nullsFirst: false }).order('id').range(from, from + PAGE - 1);
      if (id !== reqId.current) return;
      if (r.error) throw new Error(r.error.message);
      setRows(append ? [...rows, ...(r.data as T[])] : (r.data as T[]));
      setTotal(r.count ?? null);
      setMs(Math.round(performance.now() - t0));
      if (!append) { setSelected(new Set()); setAllSelected(false); }
    } catch (e) {
      if (id === reqId.current) fail(e);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (mode !== 'table') return;
    const t = setTimeout(() => void load(), search ? 120 : 0);
    return () => clearTimeout(t);
  }, [filters, search, sort, mode, dataVersion.value]);

  function applyView(v: SavedView) {
    setViewId(v.id);
    setFilters(v.filters ?? {});
    setColumns(v.columns?.length ? v.columns : props.defaultColumns);
    setSort(v.sort ?? props.defaultSort);
    setMode(v.mode);
    if (v.kanban_field) setKanbanField(v.kanban_field);
  }

  const current = myViews.find(v => v.id === viewId);
  const dirty = current && (JSON.stringify(current.filters ?? {}) !== JSON.stringify(filters)
    || JSON.stringify(current.columns) !== JSON.stringify(columns) || JSON.stringify(current.sort) !== JSON.stringify(sort)
    || current.mode !== mode || (mode === 'kanban' && current.kanban_field !== kanbanField));

  async function saveView(name?: string) {
    try {
      const values = { filters, columns, sort, mode, kanban_field: mode === 'kanban' ? kanbanField : null };
      if (name) {
        const id = uuid();
        check(await sb.from('saved_views').insert({ id, workspace_id: wsId(), object, name, position: myViews.length, ...values }));
        await loadWorkspaceMeta();
        setViewId(id);
      } else if (current) {
        check(await sb.from('saved_views').update(values).eq('id', current.id));
        await loadWorkspaceMeta();
      }
      toast('Vue enregistrée', 'success');
    } catch (e) { fail(e); }
  }

  async function deleteView() {
    if (!current || !confirm(`Supprimer la vue « ${current.name} » ? Les fiches ne sont pas touchées.`)) return;
    try {
      check(await sb.from('saved_views').delete().eq('id', current.id));
      await loadWorkspaceMeta();
      const next = views.value.find(v => v.object === object);
      if (next) applyView(next);
    } catch (e) { fail(e); }
  }

  async function selectedIds(): Promise<string[]> {
    return allSelected ? allIds(object, wsId(), filters, search) : [...selected];
  }

  async function runBulk(action: string, val?: string) {
    try {
      const ids = await selectedIds();
      if (!ids.length) return;
      if (action === 'archive' && !confirm(`Archiver ${ids.length} fiche(s) ? Elles restent récupérables (filtre « archivées »).`)) return;
      let n = 0;
      for (let i = 0; i < ids.length; i += 500) {
        n += Number(check(await sb.rpc('bulk_update', { tbl: object, ids: ids.slice(i, i + 500), action, val: val ?? null })) ?? 0);
      }
      toast(`${n} fiche(s) mise(s) à jour`, 'success');
      setBulk(null);
      bump();
    } catch (e) { fail(e); }
  }

  async function exportSelection() {
    try {
      const ids = selected.size || allSelected ? await selectedIds() : null;
      const out: T[] = [];
      for (let from = 0; ; from += 1000) {
        let q = buildQuery(undefined, false);
        if (ids) q = q.in('id', ids.slice(from, from + 1000));
        const r = await (ids ? q : q.order('id').range(from, from + 999));
        if (r.error) throw new Error(r.error.message);
        out.push(...(r.data as T[]));
        if ((ids && from + 1000 >= ids.length) || (!ids && r.data.length < 1000)) break;
      }
      await exportRowsXlsx(out, props.columns, `${object === 'people' ? 'contacts' : 'organisations'}`);
    } catch (e) { fail(e); }
  }

  const nSel = allSelected ? total ?? 0 : selected.size;
  const toggle = (id: string) => {
    setAllSelected(false);
    setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const open = (id: string) => go((object === 'people' ? 'p/' : 'o/') + id);
  const nf = countActiveFilters(filters);

  return (
    <>
      <div class="topbar">
        <h1>{props.title}</h1>
        {total !== null && <span class="badge">{total.toLocaleString('fr-FR')}</span>}
        <span class="spacer" />
        <button class="btn sm" onClick={exportSelection} title="Exporter en Excel (sélection ou filtre courant)"><Icon name="download" size={15} />Excel</button>
      </div>
      <div class="content">
        <div class="views" role="toolbar" aria-label="Vues enregistrées">
          {myViews.map(v => (
            <button key={v.id} aria-pressed={v.id === viewId} onClick={() => applyView(v)}>
              <Icon name={v.mode === 'kanban' ? 'kanban' : 'table'} size={14} />{v.name}{v.id === viewId && dirty ? ' •' : ''}
            </button>
          ))}
          <button onClick={() => setSaveAs(true)} aria-label="Nouvelle vue"><Icon name="plus" size={14} />Vue</button>
        </div>

        <div class="toolbar">
          <div class="search">
            <Icon name="search" size={16} />
            <input ref={searchRef} class="input" type="search" placeholder={object === 'people' ? 'Nom, organisation, e-mail, ville…' : 'Nom, ville, secteur…'}
              aria-label="Rechercher" value={search} onInput={e => setSearch((e.target as HTMLInputElement).value)} />
          </div>
          <button class={'btn' + (nf ? ' primary' : '')} onClick={() => setShowFilters(true)}><Icon name="filter" size={15} />Filtres{nf ? ` (${nf})` : ''}</button>
          <div class="btn-group" role="group" aria-label="Affichage">
            <button class="btn icon" aria-pressed={mode === 'table'} onClick={() => setMode('table')} title="Tableau" aria-label="Tableau"><Icon name="table" size={16} /></button>
            <button class="btn icon" aria-pressed={mode === 'kanban'} onClick={() => setMode('kanban')} title="Kanban" aria-label="Kanban"><Icon name="kanban" size={16} /></button>
          </div>
          {mode === 'table' ? (
            <Menu align="right" trigger={(o) => <button class="btn" onClick={o}><Icon name="columns" size={15} />Colonnes</button>}>
              {() => (
                <div class="col" style={{ gap: '2px' }}>
                  {props.columns.map(c => (
                    <label key={c.key} class="menu-item check">
                      <input type="checkbox" checked={columns.includes(c.key)} disabled={c.key === props.defaultColumns[0]}
                        onChange={() => setColumns(cs => cs.includes(c.key) ? cs.filter(x => x !== c.key) : [...cs, c.key])} />
                      {c.label}
                    </label>
                  ))}
                </div>
              )}
            </Menu>
          ) : (
            <KanbanFieldSelect object={object} value={kanbanField} onChange={setKanbanField} />
          )}
          <button class="btn mobile-only" onClick={() => { setSelectMode(m => !m); setSelected(new Set()); }} aria-pressed={selectMode}>Sélectionner</button>
          {current && dirty && <button class="btn" onClick={() => saveView()}>Enregistrer la vue</button>}
          {current && (
            <Menu align="right" trigger={(o) => <button class="btn icon ghost" onClick={o} aria-label="Options de la vue"><Icon name="more" /></button>}>
              {(close) => <>
                <button class="menu-item" onClick={() => { close(); setSaveAs(true); }}>Enregistrer comme nouvelle vue</button>
                <button class="menu-item" onClick={() => { close(); void deleteView(); }}>Supprimer cette vue</button>
              </>}
            </Menu>
          )}
        </div>

        {mode === 'table' ? (
          <>
            {rows.length === 0 && !loading ? (
              <div class="card"><Empty icon={object === 'people' ? 'people' : 'org'} title="Aucune fiche">
                {nf || search ? 'Aucun résultat pour ces critères.' : object === 'people' ? 'Ajoute un contact avec le bouton +, ou importe un fichier.' : 'Les organisations se créent depuis une fiche contact ou par import.'}
              </Empty></div>
            ) : (
              <>
                <div class="table-wrap responsive">
                  <table class="grid">
                    <thead>
                      <tr>
                        <th><input type="checkbox" aria-label="Tout sélectionner" checked={allSelected || (rows.length > 0 && selected.size === rows.length)}
                          onChange={e => { const c = (e.target as HTMLInputElement).checked; setSelected(c ? new Set(rows.map(r => r.id)) : new Set()); setAllSelected(false); }} /></th>
                        {visible.map(c => (
                          <th key={c.key} aria-sort={sort.field === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                            {c.sort ? (
                              <button onClick={() => setSort(s => ({ field: c.key, dir: s.field === c.key && s.dir === 'asc' ? 'desc' : 'asc' }))}>
                                {c.label}{sort.field === c.key && <Icon name={sort.dir === 'asc' ? 'sortUp' : 'sortDown'} size={12} />}
                              </button>
                            ) : c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(r => (
                        <tr key={r.id} class={selected.has(r.id) || allSelected ? 'selected' : ''} onClick={() => open(r.id)}>
                          <td onClick={e => e.stopPropagation()}><input type="checkbox" aria-label="Sélectionner" checked={allSelected || selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                          {visible.map((c, i) => <td key={c.key} class={i === 0 ? 'name' : ''}>{c.render(r)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div class="cards">
                  {rows.map(r => <MobileCard key={r.id} row={r} object={object} selectMode={selectMode} selected={selected.has(r.id)} onToggle={() => toggle(r.id)} />)}
                </div>
                <div class="table-foot">
                  {loading && <Spinner />}
                  <span>{rows.length.toLocaleString('fr-FR')} sur {(total ?? 0).toLocaleString('fr-FR')}</span>
                  <span class="xs" data-testid="query-ms">· {ms} ms</span>
                  {selected.size === rows.length && rows.length > 0 && total !== null && total > rows.length && !allSelected && (
                    <button class="btn sm" onClick={() => setAllSelected(true)}>Sélectionner les {total.toLocaleString('fr-FR')} fiches</button>
                  )}
                  <span class="spacer" />
                  {total !== null && rows.length < total && <button class="btn sm" onClick={() => load(true)} disabled={loading}>Afficher plus</button>}
                </div>
              </>
            )}
          </>
        ) : (
          <Kanban object={object} field={kanbanField} filters={filters} search={search} />
        )}

        {nSel > 0 && (
          <div class="bulkbar" role="toolbar" aria-label="Actions en lot">
            <span class="strong" style={{ color: 'inherit' }}>{nSel.toLocaleString('fr-FR')} sélectionnée(s)</span>
            <span class="spacer" />
            <button class="btn sm" onClick={() => setBulk('add_segment')}>Ajouter à un segment</button>
            <button class="btn sm" onClick={() => setBulk('add_tag')}>Étiqueter</button>
            {object === 'people' && <button class="btn sm" onClick={() => setBulk('set_lifecycle')}>Cycle de vie</button>}
            <button class="btn sm" onClick={exportSelection}>Exporter</button>
            <button class="btn sm" onClick={() => runBulk(filters.archived ? 'unarchive' : 'archive')}>{filters.archived ? 'Désarchiver' : 'Archiver'}</button>
            <button class="btn sm icon" onClick={() => { setSelected(new Set()); setAllSelected(false); }} aria-label="Annuler la sélection"><Icon name="close" size={14} /></button>
          </div>
        )}
      </div>

      {showFilters && <FilterPanel object={object} value={filters} onApply={setFilters} onClose={() => setShowFilters(false)} />}
      {saveAs && <SaveViewModal onClose={() => setSaveAs(false)} onSave={n => { setSaveAs(false); void saveView(n); }} />}
      {bulk && <BulkModal action={bulk} n={nSel} onClose={() => setBulk(null)} onRun={(v) => runBulk(bulk, v)} />}
    </>
  );
}

function MobileCard<T extends { id: string }>({ row, object, selectMode, selected, onToggle }: { row: T; object: string; selectMode: boolean; selected: boolean; onToggle: () => void }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = row as any;
  const name = object === 'people' ? r.full_name || '(sans nom)' : r.name;
  const sub = object === 'people' ? [r.primary_org_name, r.city].filter(Boolean).join(' · ') : [lbl(ORG_TYPES, r.type), r.city].filter(Boolean).join(' · ');
  return (
    <a class={'pcard' + (selected ? ' selected' : '')} href={(object === 'people' ? '#/p/' : '#/o/') + row.id}
      onClick={e => { if (selectMode) { e.preventDefault(); onToggle(); } }}>
      {selectMode && <input type="checkbox" checked={selected} aria-label="Sélectionner" onClick={e => e.stopPropagation()} onChange={onToggle} />}
      <Avatar name={name} />
      <div class="grow">
        <div class="strong ellipsis">{name}</div>
        <div class="small muted ellipsis">{sub || '\u00a0'}</div>
      </div>
      {object === 'people' && <Strength value={r.link_strength} />}
    </a>
  );
}

function SaveViewModal({ onClose, onSave }: { onClose: () => void; onSave: (n: string) => void }) {
  const [name, setName] = useState('');
  return (
    <Modal title="Nouvelle vue" onClose={onClose} footer={<>
      <button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" disabled={!name.trim()} onClick={() => onSave(name.trim())}>Enregistrer</button>
    </>}>
      <p class="small muted">La vue garde les filtres, les colonnes, le tri et l’affichage actuels.</p>
      <label class="field"><span>Nom de la vue</span>
        <input class="input" value={name} onInput={e => setName((e.target as HTMLInputElement).value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) onSave(name.trim()); }} />
      </label>
    </Modal>
  );
}

function BulkModal({ action, n, onClose, onRun }: { action: string; n: number; onClose: () => void; onRun: (v: string) => void }) {
  const [v, setV] = useState('');
  const title = action === 'add_segment' ? 'Ajouter à un segment' : action === 'add_tag' ? 'Ajouter une étiquette' : 'Changer le cycle de vie';
  return (
    <Modal title={`${title} · ${n} fiche(s)`} onClose={onClose} footer={<>
      <button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" disabled={!v} onClick={() => onRun(v)}>Appliquer</button>
    </>}>
      {action === 'add_segment' && (
        <div class="chips">{activeSegments.value.filter(s => s.kind === 'static').map(s => (
          <button key={s.id} class="chip" aria-pressed={v === s.id} onClick={() => setV(s.id)}>{s.group_name ? `${s.group_name} · ` : ''}{s.name}</button>
        ))}</div>
      )}
      {action === 'add_tag' && <input class="input" placeholder="Étiquette" value={v} onInput={e => setV((e.target as HTMLInputElement).value.trim())} />}
      {action === 'set_lifecycle' && (
        <div class="chips">{Object.entries(LIFECYCLE).filter(([k]) => k !== 'ne_plus_contacter').map(([k, l]) => (
          <button key={k} class="chip" aria-pressed={v === k} onClick={() => setV(k)}>{l}</button>
        ))}</div>
      )}
      {action === 'set_lifecycle' && <p class="xs muted">« Ne plus contacter » s’enregistre fiche par fiche (opposition datée).</p>}
    </Modal>
  );
}

// ---- Kanban -------------------------------------------------------------------
function kanbanFields(object: 'people' | 'organizations'): KanbanField[] {
  const custom = customFields.value.filter(f => f.object === object && f.type === 'list' && !f.archived_at)
    .map(f => ({ key: 'cf:' + f.key, label: f.label, db: `custom->>${f.key}`, custom: f.key, values: f.options.map(o => [o, o] as [string, string]) }));
  if (object === 'organizations') {
    return [{ key: 'type', label: 'Type', db: 'type', values: Object.entries(ORG_TYPES) }, ...custom];
  }
  return [
    { key: 'lifecycle', label: 'Cycle de vie', db: 'lifecycle', values: Object.entries(LIFECYCLE) },
    { key: 'link_strength', label: 'Force du lien', db: 'link_strength', values: [['5', '5'], ['4', '4'], ['3', '3'], ['2', '2'], ['1', '1']] },
    { key: 'checkin_frequency', label: 'Prise de nouvelles', db: 'checkin_frequency', values: Object.entries(FREQUENCY) },
    { key: 'contact_language', label: 'Langue de contact', db: 'contact_language', values: Object.entries(LANGUAGES).slice(0, 6) },
    { key: 'country', label: 'Pays', db: 'country', values: Object.entries(COUNTRIES).slice(0, 8) },
    ...custom,
  ];
}

function KanbanFieldSelect({ object, value, onChange }: { object: 'people' | 'organizations'; value: string; onChange: (v: string) => void }) {
  return (
    <select class="select" style={{ width: 'auto' }} value={value} aria-label="Regrouper par" onChange={e => onChange((e.target as HTMLSelectElement).value)}>
      {kanbanFields(object).map(f => <option key={f.key} value={f.key}>Par {f.label.toLowerCase()}</option>)}
    </select>
  );
}

function Kanban({ object, field, filters, search }: { object: 'people' | 'organizations'; field: string; filters: Filters; search: string }) {
  const def = kanbanFields(object).find(f => f.key === field) ?? kanbanFields(object)[0];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [cols, setCols] = useState<{ value: string | null; label: string; rows: any[]; count: number }[]>([]);
  const [over, setOver] = useState<string | null>(null);

  async function load() {
    const ws = wsId();
    const values: [string | null, string][] = [...def.values, [null, 'Non renseigné']];
    try {
      const out = await Promise.all(values.map(async ([v, label]) => {
        const sel = object === 'people' ? 'id,full_name,primary_org_name,city,link_strength,lifecycle,custom,next_task_due' : 'id,name,city,type,custom';
        let q = object === 'people' ? peopleQuery(ws, filters, search, sel) : orgQuery(ws, filters, search, sel);
        q = v === null ? q.is(def.db, null) : q.eq(def.db, v);
        const r = await q.order(object === 'people' ? 'name_norm' : 'name_norm').limit(40);
        if (r.error) throw new Error(r.error.message);
        return { value: v, label, rows: r.data, count: r.count ?? r.data.length };
      }));
      setCols(out.filter(c => c.value !== null || c.count > 0));
    } catch (e) { fail(e); }
  }
  useEffect(() => { void load(); }, [field, filters, search, dataVersion.value]);

  async function move(id: string, custom: Record<string, unknown>, value: string | null) {
    const tbl = object;
    let values: Record<string, unknown>;
    if (def.custom) values = { custom: { ...custom, [def.custom]: value } };
    else if (def.key === 'link_strength') values = { link_strength: value ? Number(value) : null };
    else if (def.key === 'lifecycle' && value === 'ne_plus_contacter') {
      if (!confirm('Enregistrer une opposition pour ce contact ? Il sera bloqué pour tout message.')) return;
      check(await sb.rpc('record_opposition', { pid: id, reason: 'Déplacé dans « Ne plus contacter »' }));
      bump();
      return;
    } else values = { [def.key]: value };
    if (def.key === 'checkin_frequency') values.checkin_manual = true;
    try {
      check(await sb.from(tbl).update(values).eq('id', id));
      bump();
    } catch (e) { fail(e); }
  }

  return (
    <div class="kanban">
      {cols.map(c => (
        <div key={String(c.value)} class={'kcol' + (over === String(c.value) ? ' over' : '')}
          onDragOver={e => { e.preventDefault(); setOver(String(c.value)); }} onDragLeave={() => setOver(null)}
          onDrop={e => {
            e.preventDefault(); setOver(null);
            const d = JSON.parse(e.dataTransfer!.getData('application/json'));
            void move(d.id, d.custom, c.value);
          }}>
          <div class="kcol-h"><span class="grow">{c.label}</span><span class="badge">{c.count}</span></div>
          <div class="kcol-b">
            {c.rows.map(r => (
              <div key={r.id} class="kcard" draggable onDragStart={e => e.dataTransfer!.setData('application/json', JSON.stringify({ id: r.id, custom: r.custom }))}
                onClick={() => go((object === 'people' ? 'p/' : 'o/') + r.id)}>
                <div class="row">
                  <span class="strong ellipsis">{object === 'people' ? r.full_name || '(sans nom)' : r.name}</span>
                  <span onClick={e => e.stopPropagation()}>
                    <Menu align="right" trigger={(o) => <button class="btn ghost sm icon" onClick={o} aria-label="Déplacer vers"><Icon name="more" size={14} /></button>}>
                      {(close) => cols.filter(x => x.value !== c.value).map(x => (
                        <button key={String(x.value)} class="menu-item" onClick={() => { close(); void move(r.id, r.custom, x.value); }}>Vers « {x.label} »</button>
                      ))}
                    </Menu>
                  </span>
                </div>
                <div class="small muted ellipsis">{object === 'people' ? [r.primary_org_name, r.city].filter(Boolean).join(' · ') : r.city}</div>
                {object === 'people' && def.key !== 'link_strength' && <Strength value={r.link_strength} />}
              </div>
            ))}
            {c.count > c.rows.length && <p class="xs muted" style={{ padding: '4px' }}>+ {c.count - c.rows.length} autres (affine avec la recherche ou les filtres)</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
