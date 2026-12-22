import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { sb, check } from '../lib/supabase';
import { wsId, dataVersion, fail, toast, bump } from '../lib/store';
import { todayISO, fmtDate, relDays } from '../lib/norm';
import { setTaskDone, snoozeTask, checkinDone, snoozeCheckin } from '../lib/actions';
import { cacheGet, cachePut } from '../lib/offline';
import { FREQUENCY, COMMAND_TYPES, lbl } from '../lib/labels';
import { Icon, Empty, Spinner, Menu } from '../ui/kit';
import { go } from '../lib/router';

export const todayCount = signal(0);

type TaskRow = { id: string; title: string; due_on: string; kind: string; person_id: string | null; org_id: string | null; people: { full_name: string } | null; organizations: { name: string } | null };
type Checkin = { id: string; full_name: string; primary_org_name: string | null; checkin_frequency: string; last_interaction_at: string | null; due_on: string };
type Cmd = { id: string; type: string; person_id: string | null; org_id: string | null; updated_at: string; people: { full_name: string } | null };

export function Today() {
  const [data, setData] = useState<{ tasks: TaskRow[]; upcoming: TaskRow[]; checkins: Checkin[]; cmds: Cmd[]; retention: number } | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  async function load() {
    const ws = wsId();
    try {
      const sel = 'id,title,due_on,kind,person_id,org_id,people(full_name),organizations(name)';
      const [t, u, c, k, r] = await Promise.all([
        sb.from('tasks').select(sel).eq('workspace_id', ws).is('done_at', null).is('archived_at', null).lte('due_on', todayISO()).order('due_on').limit(200),
        sb.from('tasks').select(sel).eq('workspace_id', ws).is('done_at', null).is('archived_at', null).gt('due_on', todayISO()).lte('due_on', todayISO(7)).order('due_on').limit(50),
        sb.rpc('due_checkins', { ws, lim: 100 }),
        sb.from('commands').select('id,type,person_id,org_id,updated_at,people(full_name)').eq('workspace_id', ws).eq('status', 'prete').order('updated_at', { ascending: false }).limit(50),
        sb.rpc('retention_alerts', { ws }),
      ]);
      const d = { tasks: check(t) as unknown as TaskRow[], upcoming: check(u) as unknown as TaskRow[], checkins: check(c) as Checkin[], cmds: check(k) as unknown as Cmd[], retention: Number(check(r) ?? 0) };
      setData(d);
      todayCount.value = d.tasks.length + d.checkins.length;
      void cachePut('today:' + ws, d);
    } catch (e) {
      const cached = await cacheGet<typeof data>('today:' + ws);
      if (cached) setData(cached); else fail(e);
    }
  }

  useEffect(() => { void load(); }, [dataVersion.value]);

  async function tick(id: string, fn: () => Promise<void>, label: string, undo?: () => Promise<void>) {
    setDone(s => new Set(s).add(id));
    try {
      await fn();
      toast(label, 'success', undo ? { label: 'Annuler', run: () => { void undo().then(bump); setDone(s => { const n = new Set(s); n.delete(id); return n; }); } } : undefined);
      setTimeout(() => bump(), 600);
    } catch (e) { fail(e); setDone(s => { const n = new Set(s); n.delete(id); return n; }); }
  }

  if (!data) return <><Top /><div class="content narrow"><Spinner /></div></>;
  const late = data.tasks.filter(t => t.due_on < todayISO());
  const today = data.tasks.filter(t => t.due_on === todayISO());
  const total = data.tasks.length + data.checkins.length;

  const taskItem = (t: TaskRow) => (
    <li key={t.id}>
      <button class={'tick' + (done.has(t.id) ? ' done' : '')} aria-label={'Marquer comme faite : ' + t.title}
        onClick={() => tick(t.id, () => setTaskDone(t.id, true), 'Relance cochée', () => setTaskDone(t.id, false))}>
        <Icon name="check" size={14} />
      </button>
      <div class="grow" style={{ cursor: 'pointer' }} onClick={() => go(t.person_id ? 'p/' + t.person_id : t.org_id ? 'o/' + t.org_id : 'aujourdhui')}>
        <div class="strong ellipsis">{t.title}</div>
        <div class="small muted ellipsis">
          {t.people?.full_name ?? t.organizations?.name ?? 'Sans fiche'} · <span class={t.due_on < todayISO() ? 'due-late' : ''}>{t.due_on < todayISO() ? 'en retard, ' : ''}{fmtDate(t.due_on)}</span>
        </div>
      </div>
      <Menu align="right" trigger={(o) => <button class="btn ghost sm icon" onClick={o} aria-label="Reporter"><Icon name="clock" /></button>}>
        {(close) => [1, 3, 7, 30].map(d => (
          <button key={d} class="menu-item" onClick={() => { close(); void tick(t.id, () => snoozeTask(t.id, d), `Reportée de ${d} j`); }}>
            Reporter de {d === 1 ? '1 jour' : d === 30 ? '1 mois' : d + ' jours'}
          </button>
        ))}
      </Menu>
    </li>
  );

  return (
    <>
      <Top />
      <div class="content narrow">
        <div class="stats card" style={{ marginBottom: '20px' }}>
          <div class="stat"><b>{late.length}</b><span class="muted small">en retard</span></div>
          <div class="stat"><b>{today.length}</b><span class="muted small">aujourd’hui</span></div>
          <div class="stat"><b>{data.checkins.length}</b><span class="muted small">prises de nouvelles</span></div>
          <div class="stat"><b>{data.cmds.length}</b><span class="muted small">commandes à vérifier</span></div>
        </div>

        {total === 0 && data.cmds.length === 0 && (
          <div class="card"><Empty icon="check" title="Rien à faire aujourd’hui">Les relances et les prises de nouvelles dues apparaîtront ici.</Empty></div>
        )}

        {late.length + today.length > 0 && (
          <>
            <div class="section-title"><h2>Relances</h2><span class="badge accent">{late.length + today.length}</span></div>
            <ul class="list card">{[...late, ...today].map(taskItem)}</ul>
          </>
        )}

        {data.checkins.length > 0 && (
          <>
            <div class="section-title"><h2>Prises de nouvelles dues</h2><span class="badge accent">{data.checkins.length}</span></div>
            <ul class="list card">
              {data.checkins.map(c => (
                <li key={c.id}>
                  <button class={'tick' + (done.has(c.id) ? ' done' : '')} aria-label={'Nouvelles prises : ' + c.full_name}
                    onClick={() => tick(c.id, () => checkinDone(c.id), 'Prise de nouvelles enregistrée')}>
                    <Icon name="check" size={14} />
                  </button>
                  <div class="grow" style={{ cursor: 'pointer' }} onClick={() => go('p/' + c.id)}>
                    <div class="strong ellipsis">{c.full_name}{c.primary_org_name ? <span class="muted"> · {c.primary_org_name}</span> : null}</div>
                    <div class="small muted">{lbl(FREQUENCY, c.checkin_frequency)} · dernier échange : {relDays(c.last_interaction_at)}</div>
                  </div>
                  <Menu align="right" trigger={(o) => <button class="btn ghost sm icon" onClick={o} aria-label="Reporter"><Icon name="clock" /></button>}>
                    {(close) => [7, 30, 90].map(d => (
                      <button key={d} class="menu-item" onClick={() => { close(); void tick(c.id, () => snoozeCheckin(c.id, d), `Reportée de ${d} j`); }}>
                        Reporter de {d} jours
                      </button>
                    ))}
                  </Menu>
                </li>
              ))}
            </ul>
          </>
        )}

        {data.cmds.length > 0 && (
          <>
            <div class="section-title"><h2>Commandes Claude prêtes à vérifier</h2><span class="badge accent">{data.cmds.length}</span></div>
            <ul class="list card">
              {data.cmds.map(c => (
                <li key={c.id} style={{ cursor: 'pointer' }} onClick={() => go(c.person_id ? 'p/' + c.person_id : 'reglages/commandes')}>
                  <Icon name="sparkle" />
                  <div class="grow">
                    <div class="strong">{lbl(COMMAND_TYPES, c.type)}</div>
                    <div class="small muted">{c.people?.full_name ?? ''} · {relDays(c.updated_at)}</div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        {data.upcoming.length > 0 && (
          <>
            <div class="section-title"><h2>Cette semaine</h2><span class="badge">{data.upcoming.length}</span></div>
            <ul class="list card">{data.upcoming.map(taskItem)}</ul>
          </>
        )}

        {data.retention > 0 && (
          <div class="notice warning mt-4"><Icon name="shield" />
            <span>{data.retention} prospect{data.retention > 1 ? 's' : ''} sans interaction depuis plus de 3 ans : à archiver ou à recontacter (durée de conservation).
              {' '}<a href="#/contacts?filtre=retention">Voir</a></span>
          </div>
        )}
      </div>
    </>
  );
}

function Top() {
  const d = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div class="topbar">
      <h1>Aujourd’hui</h1>
      <span class="muted small" style={{ textTransform: 'capitalize' }}>{d}</span>
    </div>
  );
}
