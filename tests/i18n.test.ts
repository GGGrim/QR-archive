import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import de from '../src/locales/de';
import { translate } from '../src/i18n';

const html = readFileSync('index.html', 'utf8');
const sources = readdirSync('src').filter((f) => f.endsWith('.ts')).map((f) => readFileSync(`src/${f}`, 'utf8'));
const keys = Object.keys(de);
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

/** All texts of index.html that carry a data-i18n marker. */
function markedTexts(): string[] {
  const out: string[] = [];
  for (const [, tag, text] of html.matchAll(/<([a-z][^>]*\sdata-i18n[^>]*)>([^<]*)/g)) {
    if (/\sdata-i18n(?=[\s/]|$)/.test(tag!)) out.push(text!);
    if (tag!.includes('data-i18n-title')) out.push(/\stitle="([^"]*)"/.exec(tag!)![1]!);
    if (tag!.includes('data-i18n-label')) out.push(/\saria-label="([^"]*)"/.exec(tag!)![1]!);
  }
  return out;
}

describe('translations', () => {
  it('cover every marked text in index.html', () => {
    expect(markedTexts().length).toBeGreaterThan(80);
    expect(markedTexts().filter((text) => !keys.includes(text))).toEqual([]);
  });

  it('contain no unused entries', () => {
    const marked = new Set(markedTexts());
    expect(keys.filter((key) => !marked.has(key) && !sources.some((s) => s.includes(`'${key}'`)))).toEqual([]);
  });

  it('use the same placeholders as the English text', () => {
    for (const [en, text] of Object.entries(de)) expect(placeholders(text), en).toEqual(placeholders(en));
  });

  it('fill in placeholders without touching inserted text', () => {
    expect(translate('en', '{n} of {total}', { n: '{total}', total: 3 })).toBe('{total} of 3');
    expect(translate('de', '{n} of {total}', { n: 1, total: 3 })).toBe('1 von 3');
  });
});

it('keeps German out of everything but src/locales', () => {
  const files = [html, ...sources, ...['src/style.css', 'public/theme.js', 'tools/restore.py', 'vite.config.ts'].map((f) => readFileSync(f, 'utf8'))];
  for (const text of files) expect(text).not.toMatch(/[äöüßÄÖÜ]|\b(und|oder|nicht|der|das|eine?|für|mit|Seite|Datei|Handy)\b/);
});
