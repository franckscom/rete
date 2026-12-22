import { useRef, useState } from 'preact/hooks';
import { Icon } from './kit';

// Dictée vocale (API Web Speech) : le bouton n'apparaît que si le navigateur la propose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

export function DictationButton({ onText, lang = 'fr-FR' }: { onText: (t: string) => void; lang?: string }) {
  const [on, setOn] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rec = useRef<any>(null);
  if (!SR) return null;
  function toggle() {
    if (on) { rec.current?.stop(); return; }
    const r = new SR();
    r.lang = lang;
    r.interimResults = false;
    r.continuous = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => {
      let t = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript;
      if (t) onText(t.trim());
    };
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    rec.current = r;
    r.start();
    setOn(true);
  }
  return (
    <button type="button" class={'btn icon' + (on ? ' primary' : '')} onClick={toggle} aria-pressed={on}
      aria-label={on ? 'Arrêter la dictée' : 'Dicter une note'} title={on ? 'Arrêter la dictée' : 'Dicter'}>
      <Icon name="mic" size={16} />
    </button>
  );
}
