import { useState } from 'preact/hooks';
import { sb } from '../lib/supabase';
import { Icon } from '../ui/kit';

export function Login() {
  const [email, setEmail] = useState(localStorage.getItem('rete-last-email') ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [err, setErr] = useState('');
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);

  // Code reçu par e-mail : indispensable pour l'app installée sur iPhone, qui ne partage pas la session de Safari.
  async function verify(e: Event) {
    e.preventDefault();
    setChecking(true);
    const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.replace(/\D/g, ''), type: 'email' });
    setChecking(false);
    if (error) setErr(/expired|invalid/i.test(error.message) ? 'Code incorrect ou expiré : demande un nouveau lien.' : error.message);
  }

  async function send(e: Event) {
    e.preventDefault();
    setState('sending');
    localStorage.setItem('rete-last-email', email.trim());
    const { error } = await sb.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
    });
    if (error) {
      setErr(/signups not allowed|not found|Signups/i.test(error.message)
        ? 'Cette adresse n’a pas accès à Rete.'
        : /rate limit|too many|seconds/i.test(error.message)
          ? 'Trop de demandes d’e-mail pour le moment : réessaie dans une heure. Le dernier code reçu reste valable une heure.'
          : error.message);
      setState('error');
    } else setState('sent');
  }

  return (
    <div class="login">
      <div class="card">
        <div class="row gap-3" style={{ marginBottom: '24px' }}>
          <span class="disc" aria-hidden="true" />
          <div>
            <div class="brand-mark">Rete<span>.</span></div>
            <div class="muted small">Le réseau de FrancksCom</div>
          </div>
        </div>
        {state === 'sent' ? (
          <form class="col gap-3" onSubmit={verify}>
            <div class="notice success"><Icon name="mail" />E-mail envoyé à {email}. Clique le lien sur cet appareil, ou tape le code reçu.</div>
            <label class="field">
              <span>Code reçu par e-mail</span>
              <input class="input lg" inputMode="numeric" autocomplete="one-time-code" placeholder="123456" value={code}
                onInput={e => { setCode((e.target as HTMLInputElement).value); setErr(''); }} />
            </label>
            {err && <div class="notice danger">{err}</div>}
            <button class="btn primary lg" disabled={checking || code.replace(/\D/g, '').length < 6}>{checking ? 'Vérification…' : 'Se connecter'}</button>
            <button type="button" class="btn ghost" onClick={() => { setState('idle'); setCode(''); setErr(''); }}>Changer d’adresse ou renvoyer</button>
          </form>
        ) : (
          <form class="col gap-3" onSubmit={send}>
            <label class="field">
              <span>Adresse e-mail</span>
              <input class="input lg" type="email" required autocomplete="email" value={email}
                onInput={e => setEmail((e.target as HTMLInputElement).value)} />
            </label>
            {state === 'error' && <div class="notice danger">{err}</div>}
            <button class="btn primary lg" disabled={state === 'sending'}>
              {state === 'sending' ? 'Envoi…' : 'Recevoir un lien de connexion'}
            </button>
            <p class="muted xs">Aucun mot de passe : un lien et un code, valables une heure, arrivent par e-mail.</p>
          </form>
        )}
      </div>
    </div>
  );
}
