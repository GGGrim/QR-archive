import { describe, expect, it } from 'vitest';
import { isPdf, pageScale } from '../src/scan-pdf';

describe('PDF einlesen', () => {
  it('erkennt PDFs an Typ oder Endung', () => {
    expect(isPdf({ name: 'scan', type: 'application/pdf' })).toBe(true);
    expect(isPdf({ name: 'SCAN.PDF', type: '' })).toBe(true);
    expect(isPdf({ name: 'scan.pdf.png', type: 'image/png' })).toBe(false);
  });

  it('wandelt A4 mit 600 dpi und A3 mit mindestens 400 dpi um', () => {
    expect(pageScale(595.2, 841.8)).toBeCloseTo(600 / 72);
    expect(pageScale(841.89, 1190.55)).toBeGreaterThan(400 / 72);
  });

  it('begrenzt sehr große und sehr lange Seiten', () => {
    const a0 = pageScale(2384, 3370);
    expect(2384 * a0 * 3370 * a0).toBeLessThanOrEqual(36_000_001);
    expect(14_400 * pageScale(100, 14_400)).toBeLessThanOrEqual(32_001);
  });
});

it('bleibt unter der Bildgröße, die das Gerät verarbeitet', () => {
  const [w, h] = [595.28, 841.89];
  const scale = pageScale(w, h, 600, 16_000_000);
  expect(w * scale * h * scale).toBeLessThanOrEqual(16_000_001);
  expect(scale).toBeGreaterThan(300 / 72);
});
