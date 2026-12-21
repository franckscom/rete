import { useState } from 'preact/hooks';
import { activeSegments, fail, toast, bump } from '../lib/store';
import { createPerson, findOrCreateOrg, linkPersonOrg } from '../lib/actions';
import { parseBlock, isPersonalEmail, type Proposal } from '../lib/parse';
import { splitName, todayISO, normPhone, normCountry } from '../lib/norm';
import { COUNTRY_LANG, COUNTRY_TZ, COUNTRIES, lbl } from '../lib/labels';
import { go } from '../lib/router';
import type { ContactItem } from '../lib/types';
import { Icon, Modal } from '../ui/kit';
import { commandeClaude } from './PersonPage';

export function QuickAdd({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [context, setContext] = useState('');
  const [seg, setSeg] = useState<string[]>(JSON.parse(localStorage.getItem('rete-quick-seg') ?? '[]'));
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState('');
  const [props, setProps] = useState<Proposal[] | null>(null);
  const [busy, setBusy] = useState(false);

  function analyse() {
    const p = parseBlock(text);
    setProps(p);
    const fn = p.find(x => x.field === 'first_name')?.value ?? '';
    const ln = p.find(x => x.field === 'last_name')?.value ?? '';
    if ((fn || ln) && !name) setName(`${fn} ${ln}`.trim());
  }

  async function save(openAfter: boolean, again = false) {
    if (!name.trim() && !(props ?? []).some(p => p.on && p.field === 'email')) return;
    setBusy(true);
    try {
      const on = (props ?? []).filter(p => p.on);
      const get = (f: string) => on.find(p => p.field === f)?.value;
      const n = splitName(name.trim());
      const first = get('first_name') && name.trim() === `${get('first_name')} ${get('last_name') ?? ''}`.trim() ? get('first_name')! : n.first;
      const last = get('last_name') && name.trim() === `${get('first_name') ?? ''} ${get('last_name')}`.trim() ? get('last_name')! : n.last;
      const src = paste && text ? 'texte collé' : 'saisie rapide';
      const contacts: ContactItem[] = [];
      for (const p of on) {
        if (p.field === 'email') contacts.push({ kind: 'email', label: isPersonalEmail(p.value) ? 'perso' : 'pro', value: p.value, source: src, date: todayISO() });
        if (p.field === 'phone') contacts.push({ kind: 'phone', label: 'fixe', value: p.value, norm: normPhone(p.value), source: src, date: todayISO() });
        if (p.field === 'mobile') contacts.push({ kind: 'phone', label: 'mobile', value: p.value, norm: normPhone(p.value), source: src, date: todayISO() });
        if (p.field === 'linkedin') contacts.push({ kind: 'linkedin', value: p.value, source: src, date: todayISO() });
        if (p.field === 'site') contacts.push({ kind: 'site', value: p.value, source: src, date: todayISO() });
      }
      const rawCountry = get('country');
      const country = rawCountry ? normCountry(rawCountry) ?? null : null;
      const id = await createPerson({
        first_name: first, last_name: last, origin: context.trim() || null, met_on: todayISO(), segment_ids: seg, contacts,
        city: get('city') ?? null, country, contact_language: country ? COUNTRY_LANG[country] ?? null : null,
        timezone: country ? COUNTRY_TZ[country] ?? null : null, notes: paste && text.trim() ? `Texte collé à la création :\n${text.trim()}` : null,
      });
      const org = get('org_name');
      if (org && navigator.onLine) {
        try { await linkPersonOrg(id, await findOrCreateOrg(org), get('job_title') ?? null); } catch (e) { console.warn(e); }
      }
      localStorage.setItem('rete-quick-seg', JSON.stringify(seg));
      toast(`${name.trim() || 'Contact'} ajouté`, 'success', { label: 'Ouvrir', run: () => go('p/' + id) });
      bump();
      if (again) { setName(''); setContext(''); setText(''); setProps(null); setBusy(false); return; }
      onClose();
      if (openAfter) go('p/' + id);
    } catch (e) { fail(e); setBusy(false); }
  }

  async function askClaude() {
    if (!text.trim()) return;
    await commandeClaude(null, 'decoupage_texte', { texte: text.trim(), contexte: context.trim() || null, segments: seg });
    onClose();
  }

  const groups = new Map<string, typeof activeSegments.value>();
  for (const s of activeSegments.value.filter(s => s.kind === 'static')) {
    const g = s.group_name || 'Autres';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(s);
  }

  return (
    <Modal title="Nouveau contact" onClose={onClose} footer={<>
      <button class="btn ghost" onClick={() => save(false, true)} disabled={busy || !name.trim()}>Enregistrer et nouveau</button>
      <span class="spacer" />
      <button class="btn" onClick={() => save(true)} disabled={busy || !name.trim()}>Enregistrer et ouvrir</button>
      <button class="btn primary" onClick={() => save(false)} disabled={busy || !name.trim()}>Enregistrer</button>
    </>}>
      <label class="field"><span>Prénom et nom</span>
        <input class="input lg" autocomplete="off" placeholder="ex. Giulia Russo" value={name} onInput={e => setName((e.target as HTMLInputElement).value)}
          onKeyDown={e => { if (e.key === 'Enter' && name.trim()) void save(false); }} />
      </label>
      <label class="field"><span>Contexte de la rencontre</span>
        <input class="input" placeholder="ex. Salon TTG Rimini, stand Sicilia" value={context} onInput={e => setContext((e.target as HTMLInputElement).value)}
          onKeyDown={e => { if (e.key === 'Enter' && name.trim()) void save(false); }} />
      </label>
      <div class="col">
        <span class="label">Segment</span>
        {[...groups.entries()].map(([g, list]) => (
          <div key={g} class="chips" role="group" aria-label={g}>
            {list.map(s => (
              <button key={s.id} type="button" class="chip" aria-pressed={seg.includes(s.id)}
                onClick={() => setSeg(v => v.includes(s.id) ? v.filter(x => x !== s.id) : [...v, s.id])}>{s.name}</button>
            ))}
          </div>
        ))}
      </div>

      {!paste ? (
        <button class="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setPaste(true)}><Icon name="note" size={15} />Coller une signature ou une carte de visite</button>
      ) : (
        <div class="panel col">
          <label class="field"><span>Texte collé</span>
            <textarea class="textarea" rows={5} placeholder="Colle ici une signature de mail, une carte de visite tapée ou un profil copié" value={text}
              onInput={e => setText((e.target as HTMLTextAreaElement).value)} />
          </label>
          <div class="row wrap">
            <button class="btn" disabled={!text.trim()} onClick={analyse}>Proposer un découpage</button>
            <button class="btn ghost" disabled={!text.trim()} onClick={askClaude} title="Claude découpera le texte dans une conversation"><Icon name="sparkle" size={15} />Commander à Claude</button>
          </div>
          {props && (props.length === 0 ? <p class="small muted">Rien de reconnu : complète à la main ou commande le découpage à Claude.</p> : (
            <div class="col" style={{ gap: '4px' }}>
              <span class="xs muted">Coche ce qui est juste, corrige si besoin :</span>
              {props.map((p, k) => (
                <div key={k} class="row">
                  <input type="checkbox" checked={p.on} aria-label={'Garder ' + p.label} onChange={() => setProps(ps => ps!.map((x, i) => i === k ? { ...x, on: !x.on } : x))} />
                  <span class="small muted" style={{ width: '130px', flexShrink: 0 }}>{p.label}</span>
                  <input class="input" style={{ height: '32px' }} aria-label={p.label} value={p.field === 'country' ? lbl(COUNTRIES, p.value) : p.value}
                    onInput={e => setProps(ps => ps!.map((x, i) => i === k ? { ...x, value: (e.target as HTMLInputElement).value } : x))} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
