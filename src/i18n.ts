/** Deutsch und Englisch. Beide Fassungen stehen immer direkt nebeneinander im Code. */
export type Language = 'de' | 'en';
export const LANGUAGES: Record<Language, string> = { de: 'Deutsch', en: 'English' };

const KEY = 'setting:language';
let current: Language = 'de';
const listeners: (() => void)[] = [];

export const language = (): Language => current;
export const pick = (lang: Language, de: string, en: string): string => (lang === 'en' ? en : de);
/** Text in der Sprache der Oberfläche. */
export const t = (de: string, en: string): string => pick(current, de, en);
export const locale = (lang: Language = current): string => (lang === 'en' ? 'en-GB' : 'de-DE');

export function decimal(n: number, digits: number, lang: Language = current): string {
  return n.toLocaleString(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Übersetzt die festen Texte aus index.html; dort steht Deutsch im Element und Englisch in data-en. */
function translatePage(): void {
  document.documentElement.lang = current;
  const swap = (el: HTMLElement, key: string, read: () => string, write: (s: string) => void) => {
    el.dataset[`de${key}`] ??= read();
    write(el.dataset[`${current}${key}`]!);
  };
  for (const el of document.querySelectorAll<HTMLElement>('[data-en]')) {
    swap(el, '', () => el.textContent ?? '', (s) => (el.textContent = s));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-en-title]')) {
    swap(el, 'Title', () => el.title, (s) => (el.title = s));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-en-label]')) {
    swap(el, 'Label', () => el.ariaLabel ?? '', (s) => (el.ariaLabel = s));
  }
}

export function initLanguage(): void {
  const saved = localStorage.getItem(KEY);
  current = saved === 'de' || saved === 'en' ? saved : navigator.language.startsWith('de') ? 'de' : 'en';
  translatePage();
}

export function setLanguage(lang: Language): void {
  current = lang;
  localStorage.setItem(KEY, lang);
  translatePage();
  for (const f of listeners) f();
}

export function onLanguage(f: () => void): void {
  listeners.push(f);
}
