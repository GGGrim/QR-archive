// Läuft vor dem ersten Zeichnen, sonst blitzt beim Start kurz das helle Design auf.
// Eigene Datei, weil die Content-Security-Policy eingebettete Skripte sperrt.
(() => {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const contrast = matchMedia('(prefers-contrast: more)');
  const CHOICES = ['light', 'dark', 'contrast-light', 'contrast-dark'];
  const apply = () => {
    let saved = null;
    try {
      saved = localStorage.getItem('setting:theme');
    } catch {
      // Speicher gesperrt, dann gilt das System
    }
    const system = (contrast.matches ? 'contrast-' : '') + (dark.matches ? 'dark' : 'light');
    const choice = CHOICES.includes(saved) ? saved : system;
    const high = choice.startsWith('contrast-');
    const theme = choice.replace('contrast-', '');
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.contrast = high ? 'high' : 'normal';
    document.querySelector('meta[name=theme-color]').content = high ? '#000000' : theme === 'dark' ? '#0a151d' : '#172C3C';
  };
  apply();
  dark.addEventListener('change', apply);
  contrast.addEventListener('change', apply);
  addEventListener('themechange', apply);
})();
