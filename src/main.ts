import './ui/style.css';
import '@fontsource-variable/bricolage-grotesque';
import { App } from './ui/app';
import { initTheme } from './ui/theme';
import { initLang } from './i18n';

initLang();
initTheme();

new App(document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline support is optional.
    });
  });
}
