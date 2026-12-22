import { useState } from 'preact/hooks';
import { sb } from '../lib/supabase';
import { Icon } from '../ui/kit';

export function Login() {
  const [email, setEmail] = useState(localStorage.getItem('rete-last-email') ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [err, setErr] = useState('');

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
          <div class="col gap-3">
            <div class="notice success"><Icon name="mail" />Lien de connexion envoyé à {email}. Ouvre-le sur cet appareil.</div>
            <button class="btn ghost" onClick={() => setState('idle')}>Changer d’adresse</button>
          </div>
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
            <p class="muted xs">Aucun mot de passe : un lien valable une heure arrive par e-mail.</p>
          </form>
        )}
      </div>
    </div>
  );
}
