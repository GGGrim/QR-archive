import { describe, expect, it } from 'vitest';
import { isPdf, pageScale } from '../src/scan-pdf';

describe('reading PDFs', () => {
  it('recognises PDFs by type or extension', () => {
    expect(isPdf({ name: 'scan', type: 'application/pdf' })).toBe(true);
    expect(isPdf({ name: 'SCAN.PDF', type: '' })).toBe(true);
    expect(isPdf({ name: 'scan.pdf.png', type: 'image/png' })).toBe(false);
  });

  it('converts A4 at 600 dpi and A3 at 400 dpi or more', () => {
    expect(pageScale(595.2, 841.8)).toBeCloseTo(600 / 72);
    expect(pageScale(841.89, 1190.55)).toBeGreaterThan(400 / 72);
  });

  it('limits very large and very long pages', () => {
    const a0 = pageScale(2384, 3370);
    expect(2384 * a0 * 3370 * a0).toBeLessThanOrEqual(36_000_001);
    expect(14_400 * pageScale(100, 14_400)).toBeLessThanOrEqual(32_001);
  });
});

it('stays below the image size that the device can handle', () => {
  const [w, h] = [595.28, 841.89];
  const scale = pageScale(w, h, 600, 16_000_000);
  expect(w * scale * h * scale).toBeLessThanOrEqual(16_000_001);
  expect(scale).toBeGreaterThan(300 / 72);
});
