import { signal } from '@preact/signals';

// Routeur par ancre (#/…) : compatible GitHub Pages, aucune donnée personnelle dans l'adresse (identifiants opaques).
function parse() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs ?? '') };
}

export const route = signal(parse());
window.addEventListener('hashchange', () => { route.value = parse(); window.scrollTo(0, 0); });

export function go(path: string) {
  location.hash = '#/' + path.replace(/^\//, '');
}
