import { useEffect, useState } from 'preact/hooks';
import { sb, configured } from './lib/supabase';
import {
  session, authReady, loadWorkspaces, loadWorkspaceMeta, currentWs, isDemo, online, pendingWrites,
  restoreCachedWorkspaces, currentWsId, fail, dataVersion,
} from './lib/store';
import { route, go } from './lib/router';
import { initOffline } from './lib/offline';
import { Icon, Toasts, Spinner } from './ui/kit';
import { Login } from './screens/Login';
import { Today } from './screens/Today';
import { PeopleList } from './screens/PeopleList';
import { OrgList } from './screens/OrgList';
import { PersonPage } from './screens/PersonPage';
import { OrgPage } from './screens/OrgPage';
import { QuickAdd } from './screens/QuickAdd';
import { ImportScreen } from './screens/Import';
import { Settings } from './screens/Settings';
import { todayCount } from './screens/Today';

const NAV = [
  { path: 'aujourdhui', label: 'Aujourd’hui', icon: 'today' },
  { path: 'contacts', label: 'Contacts', icon: 'people' },
  { path: 'organisations', label: 'Organisations', icon: 'org' },
  { path: 'import', label: 'Import', icon: 'import' },
  { path: 'reglages', label: 'Réglages', icon: 'settings' },
];

export function App() {
  const [quick, setQuick] = useState(false);

  useEffect(() => {
    initOffline();
    restoreCachedWorkspaces();
    sb.auth.getSession().then(({ data }) => {
      session.value = data.session;
      authReady.value = true;
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => { session.value = s; });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session.value) return;
    (async () => {
      try {
        if (navigator.onLine) await loadWorkspaces();
        await loadWorkspaceMeta();
      } catch (e) {
        if (navigator.onLine) fail(e);
      }
    })();
  }, [session.value?.user.id]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setQuick(true); }
      if (e.key === '/') { e.preventDefault(); go('contacts?focus=1'); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (!configured) {
    return <div class="login"><div class="card"><h1>Configuration manquante</h1><p class="muted mt-2">Les variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY ne sont pas définies.</p></div></div>;
  }
  if (!authReady.value) return <div class="login"><Spinner /></div>;
  if (!session.value) return <><Login /><Toasts /></>;
  if (!currentWsId.value) return <div class="login"><Spinner /></div>;

  const [section, id] = route.value.parts;
  const active = section || 'aujourdhui';
  void dataVersion.value;
  let screen;
  switch (active) {
    case 'contacts': screen = <PeopleList key={currentWsId.value} />; break;
    case 'organisations': screen = <OrgList key={currentWsId.value} />; break;
    case 'p': screen = <PersonPage id={id} key={id} />; break;
    case 'o': screen = <OrgPage id={id} key={id} />; break;
    case 'import': screen = <ImportScreen key={currentWsId.value} />; break;
    case 'reglages': screen = <Settings tab={id} key={currentWsId.value} />; break;
    default: screen = <Today key={currentWsId.value} />;
  }
  const navActive = active === 'p' ? 'contacts' : active === 'o' ? 'organisations' : active;
  const count = todayCount.value;

  return (
    <>
      {isDemo.value && <div class="demo-banner">MODE DÉMO · données fictives</div>}
      {!online.value && <div class="offline-banner"><Icon name="wifiOff" size={14} /> Hors ligne · fiches récentes consultables{pendingWrites.value ? ` · ${pendingWrites.value} modification(s) en attente` : ''}</div>}
      <div class="shell">
        <aside class="sidebar">
          <div class="brand">
            <span class="brand-mark">Rete<span>.</span></span>
            <span class="brand-sub">FrancksCom</span>
          </div>
          <nav class="nav" aria-label="Navigation principale">
            {NAV.map(n => (
              <a key={n.path} href={'#/' + n.path} aria-current={navActive === n.path ? 'page' : undefined}>
                <Icon name={n.icon} />{n.label}
                {n.path === 'aujourdhui' && count > 0 && <span class="count">{count}</span>}
              </a>
            ))}
          </nav>
          <button class="btn primary mt-4" onClick={() => setQuick(true)}><Icon name="plus" />Nouveau contact</button>
          <div class="sidebar-foot">
            <span class="muted xs">{currentWs.value?.name}</span>
            <span class="muted xs ellipsis" title={session.value.user.email}>{session.value.user.email}</span>
          </div>
        </aside>
        <main class="main">{screen}</main>
      </div>
      <nav class="tabbar" aria-label="Navigation">
        {NAV.map(n => (
          <a key={n.path} href={'#/' + n.path} aria-current={navActive === n.path ? 'page' : undefined}>
            <Icon name={n.icon} size={22} />{n.label}
            {n.path === 'aujourdhui' && count > 0 && <span class="dot">{count}</span>}
          </a>
        ))}
      </nav>
      <button class="fab" onClick={() => setQuick(true)} aria-label="Nouveau contact (raccourci N)"><Icon name="plus" size={26} /></button>
      {quick && <QuickAdd onClose={() => setQuick(false)} />}
      <Toasts />
    </>
  );
}
