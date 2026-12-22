/**
 * English is the source language: the English text itself is the key. Translations live in
 * src/locales; a missing one is a type error in the code and a failing test for index.html.
 */
import de from './locales/de';

export type Language = 'de' | 'en';
export const LANGUAGES: Record<Language, string> = { de: 'Deutsch', en: 'English' };
export type MessageKey = keyof typeof de;
type Params = Record<string, string | number>;

const KEY = 'setting:language';
let current: Language = 'en';
const listeners: (() => void)[] = [];

export const language = (): Language => current;
export const locale = (lang: Language = current): string => (lang === 'en' ? 'en-GB' : 'de-DE');

/** Text in the given language; replaces placeholders such as {count}. */
export function translate(lang: Language, key: MessageKey, params: Params = {}): string {
  const text: string = lang === 'de' ? de[key] : key;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => String(params[name] ?? placeholder));
}
/** Text in the language of the interface. */
export const t = (key: MessageKey, params?: Params): string => translate(current, key, params);

/** Number with the matching noun, for example "1 page" or "2 pages". */
export const plural = (n: number, one: MessageKey, many: MessageKey): string => `${n.toLocaleString(locale())} ${t(n === 1 ? one : many)}`;

export const percentage = (n: number): string => (current === 'de' ? `${n} %` : `${n}%`);

export function decimal(n: number, digits: number, lang: Language = current): string {
  return n.toLocaleString(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/**
 * Translates the fixed texts of index.html. The markers data-i18n (text), data-i18n-title and
 * data-i18n-label are empty in the file and keep the English original from the first run on.
 */
function translatePage(): void {
  document.documentElement.lang = current;
  const apply = (marker: string, attribute: string, read: (el: HTMLElement) => string, write: (el: HTMLElement, text: string) => void) => {
    for (const el of document.querySelectorAll<HTMLElement>(`[${marker}]`)) {
      el.dataset[attribute] ||= read(el);
      write(el, t(el.dataset[attribute] as MessageKey));
    }
  };
  apply('data-i18n', 'i18n', (el) => el.textContent ?? '', (el, text) => (el.textContent = text));
  apply('data-i18n-title', 'i18nTitle', (el) => el.title, (el, text) => (el.title = text));
  apply('data-i18n-label', 'i18nLabel', (el) => el.ariaLabel ?? '', (el, text) => (el.ariaLabel = text));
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
