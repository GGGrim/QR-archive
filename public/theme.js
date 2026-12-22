// Runs before the first paint, otherwise the light theme flashes briefly at startup.
// A separate file because the Content Security Policy blocks inline scripts.
(() => {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const contrast = matchMedia('(prefers-contrast: more)');
  const CHOICES = ['light', 'dark', 'contrast-light', 'contrast-dark'];
  const apply = () => {
    let saved = null;
    try {
      saved = localStorage.getItem('setting:theme');
    } catch {
      // storage is blocked, so follow the system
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
