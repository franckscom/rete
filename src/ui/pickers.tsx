import { useEffect, useRef, useState } from 'preact/hooks';
import { sb } from '../lib/supabase';
import { wsId } from '../lib/store';
import { applySearch } from '../lib/query';

type Hit = { id: string; label: string; sub?: string };

function Picker({ table, placeholder, onPick, allowCreate, exclude }: {
  table: 'people' | 'organizations'; placeholder: string; onPick: (h: Hit | { id: null; label: string }) => void; allowCreate?: boolean; exclude?: string;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => {
    clearTimeout(t.current);
    if (!q.trim()) { setHits([]); return; }
    t.current = window.setTimeout(async () => {
      const sel = table === 'people' ? 'id,full_name,primary_org_name' : 'id,name,city';
      let query = sb.from(table).select(sel).eq('workspace_id', wsId()).is('archived_at', null);
      query = applySearch(query, q);
      const r = await query.limit(8);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setHits((r.data ?? []).filter((x: any) => x.id !== exclude).map((x: any) => table === 'people'
        ? { id: x.id, label: x.full_name, sub: x.primary_org_name } : { id: x.id, label: x.name, sub: x.city }));
    }, 120);
  }, [q]);
  return (
    <div class="col" style={{ gap: '4px' }}>
      <input class="input" placeholder={placeholder} value={q} onInput={e => setQ((e.target as HTMLInputElement).value)} />
      {(hits.length > 0 || (allowCreate && q.trim())) && (
        <div class="card" style={{ padding: '4px' }}>
          {hits.map(h => (
            <button key={h.id} type="button" class="menu-item" onClick={() => onPick(h)}>
              <span class="strong">{h.label}</span>{h.sub && <span class="muted"> · {h.sub}</span>}
            </button>
          ))}
          {allowCreate && q.trim() && !hits.some(h => h.label.toLowerCase() === q.trim().toLowerCase()) && (
            <button type="button" class="menu-item" onClick={() => onPick({ id: null, label: q.trim() })}>+ Créer « {q.trim()} »</button>
          )}
        </div>
      )}
    </div>
  );
}

export const PersonPicker = (p: { onPick: (h: Hit) => void; exclude?: string; placeholder?: string }) =>
  <Picker table="people" placeholder={p.placeholder ?? 'Chercher une personne…'} exclude={p.exclude} onPick={h => h.id && p.onPick(h as Hit)} />;

export const OrgPicker = (p: { onPick: (h: { id: string | null; label: string }) => void }) =>
  <Picker table="organizations" placeholder="Chercher ou créer une organisation…" allowCreate onPick={p.onPick} />;
