import { render } from 'preact';
import './theme.css';
import './app.css';
import { App } from './App';
import { applyTheme } from './lib/store';

applyTheme();
render(<App />, document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(e => console.warn('SW', e));
  });
}
