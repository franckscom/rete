import { useState } from 'preact/hooks';
import { customFields } from '../lib/store';
import { fmtDate, normUrl } from '../lib/norm';
import { Modal, Field, Select } from './kit';

export function CustomFieldsView({ object, values }: { object: 'people' | 'organizations'; values: Record<string, unknown> }) {
  const defs = customFields.value.filter(f => f.object === object && !f.archived_at);
  return (
    <dl class="kv">
      {defs.map(f => {
        const v = values?.[f.key];
        let out: preact.ComponentChildren = <span class="muted">—</span>;
        if (v !== undefined && v !== null && v !== '') {
          if (f.type === 'checkbox') out = v ? 'Oui' : 'Non';
          else if (f.type === 'date') out = fmtDate(String(v));
          else if (f.type === 'link') out = <a href={normUrl(String(v))} target="_blank" rel="noopener noreferrer">{String(v)}</a>;
          else out = String(v);
        }
        return <><dt key={f.key + 'k'}>{f.label}</dt><dd key={f.key + 'v'}>{out}</dd></>;
      })}
    </dl>
  );
}

export function CustomFieldsEditor({ object, values, onClose, onSave }: {
  object: 'people' | 'organizations'; values: Record<string, unknown>; onClose: () => void; onSave: (v: Record<string, unknown>) => void;
}) {
  const defs = customFields.value.filter(f => f.object === object && !f.archived_at);
  const [v, setV] = useState<Record<string, unknown>>({ ...values });
  const set = (k: string, x: unknown) => setV(o => ({ ...o, [k]: x }));
  return (
    <Modal title="Champs personnalisés" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Annuler</button><button class="btn primary" onClick={() => onSave(v)}>Enregistrer</button></>}>
      {defs.map(f => (
        f.type === 'checkbox'
          ? <label key={f.key} class="check"><input type="checkbox" checked={Boolean(v[f.key])} onChange={e => set(f.key, (e.target as HTMLInputElement).checked)} />{f.label}</label>
          : <Field key={f.key} label={f.label}>
            {f.type === 'list'
              ? <Select value={String(v[f.key] ?? '')} empty="—" options={f.options.map(o => [o, o] as [string, string])} onChange={x => set(f.key, x || null)} />
              : <input class="input" {...({ type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'link' ? 'url' : 'text' } as object)}
                value={String(v[f.key] ?? '')}
                onInput={e => { const s = (e.target as HTMLInputElement).value; set(f.key, f.type === 'number' ? (s === '' ? null : Number(s)) : s || null); }} />}
          </Field>
      ))}
    </Modal>
  );
}
