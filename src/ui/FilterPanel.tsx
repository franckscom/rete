import { useEffect, useState } from 'preact/hooks';
import { sb } from '../lib/supabase';
import { wsId, activeSegments } from '../lib/store';
import type { Filters } from '../lib/types';
import { LIFECYCLE, ROLES, LANGUAGES, COUNTRIES, LEGAL_BASES, ORG_TYPES, lbl } from '../lib/labels';
import { ChipSelect, Modal, Select } from './kit';

export function FilterPanel({ value, onApply, onClose, object }: {
  value: Filters; onApply: (f: Filters) => void; onClose: () => void; object: 'people' | 'organizations';
}) {
  const [f, setF] = useState<Filters>({ ...value });
  const [countries, setCountries] = useState<[string, string][]>([]);
  const [langs, setLangs] = useState<[string, string][]>([]);
  const [tags, setTags] = useState<[string, string][]>([]);
  const set = (k: keyof Filters, v: unknown) => setF(x => ({ ...x, [k]: v }));

  useEffect(() => {
    const ws = wsId();
    void sb.rpc('distinct_values', { ws, field: 'country' }).then(r =>
      setCountries((r.data ?? []).filter((x: { value: string | null }) => x.value).map((x: { value: string; n: number }) => [x.value, `${lbl(COUNTRIES, x.value)} (${x.n})`])));
    void sb.rpc('distinct_values', { ws, field: 'contact_language' }).then(r =>
      setLangs((r.data ?? []).filter((x: { value: string | null }) => x.value).map((x: { value: string; n: number }) => [x.value, `${lbl(LANGUAGES, x.value)} (${x.n})`])));
    void sb.rpc('distinct_tags', { ws }).then(r =>
      setTags((r.data ?? []).map((x: { value: string; n: number }) => [x.value, `${x.value} (${x.n})`])));
  }, []);

  const groups = new Map<string, [string, string][]>();
  for (const s of activeSegments.value) {
    const g = s.group_name || 'Autres';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push([s.id, s.kind === 'dynamic' ? s.name + ' ⟳' : s.name]);
  }

  return (
    <Modal title="Filtres" onClose={onClose} wide footer={<>
      <button class="btn ghost" onClick={() => setF({})}>Tout effacer</button>
      <span class="spacer" />
      <button class="btn" onClick={onClose}>Annuler</button>
      <button class="btn primary" onClick={() => { onApply(f); onClose(); }}>Appliquer</button>
    </>}>
      <div class="col">
        <span class="label">Segments</span>
        {[...groups.entries()].map(([g, opts]) => (
          <div key={g} class="col" style={{ gap: '4px' }}>
            <span class="xs muted">{g}</span>
            <ChipSelect options={opts} value={f.segments ?? []} onChange={v => set('segments', v)} label={g} />
          </div>
        ))}
      </div>
      {object === 'people' ? (
        <>
          <div class="col"><span class="label">Cycle de vie</span><ChipSelect options={LIFECYCLE} value={f.lifecycles ?? []} onChange={v => set('lifecycles', v)} /></div>
          <div class="col"><span class="label">Rôle</span><ChipSelect options={ROLES} value={f.roles ?? []} onChange={v => set('roles', v)} /></div>
          {countries.length > 0 && <div class="col"><span class="label">Pays</span><ChipSelect options={countries} value={f.countries ?? []} onChange={v => set('countries', v)} /></div>}
          {langs.length > 0 && <div class="col"><span class="label">Langue de contact</span><ChipSelect options={langs} value={f.languages ?? []} onChange={v => set('languages', v)} /></div>}
          <div class="grid-3">
            <label class="field"><span>Force du lien minimale</span>
              <Select value={String(f.strengthMin ?? '')} onChange={v => set('strengthMin', v ? Number(v) : undefined)} empty="Toutes"
                options={[['1', '1 et plus'], ['2', '2 et plus'], ['3', '3 et plus'], ['4', '4 et plus'], ['5', '5']]} />
            </label>
            <label class="field"><span>Dernière interaction</span>
              <Select value={f.lastInteraction ?? ''} onChange={v => set('lastInteraction', v)} empty="Peu importe"
                options={[['lt30', 'Moins de 30 jours'], ['lt90', 'Moins de 3 mois'], ['gt90', 'Plus de 3 mois'], ['gt365', 'Plus d’un an'], ['gt1095', 'Plus de 3 ans'], ['never', 'Jamais']]} />
            </label>
            <label class="field"><span>Opposition</span>
              <Select value={f.dnc ?? ''} onChange={v => set('dnc', v)} empty="Tous" options={[['hide', 'Masquer les oppositions'], ['only', 'Seulement les oppositions']]} />
            </label>
          </div>
          <div class="col"><span class="label">Base légale (e-mail)</span><ChipSelect options={LEGAL_BASES} value={f.legalBases ?? []} onChange={v => set('legalBases', v)} /></div>
        </>
      ) : (
        <>
          <div class="col"><span class="label">Type</span><ChipSelect options={ORG_TYPES} value={f.types ?? []} onChange={v => set('types', v)} /></div>
        </>
      )}
      {object === 'people' && tags.length > 0 && <div class="col"><span class="label">Étiquettes</span><ChipSelect options={tags} value={f.tags ?? []} onChange={v => set('tags', v)} /></div>}
      <label class="check"><input type="checkbox" checked={Boolean(f.archived)} onChange={e => set('archived', (e.target as HTMLInputElement).checked)} />Afficher les fiches archivées (à la place des actives)</label>
    </Modal>
  );
}
