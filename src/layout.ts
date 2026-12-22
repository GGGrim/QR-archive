/** Layout of the test codes on A4. All dimensions in mm, origin at the top left. */
import { QUIET_ZONE, byteCapacity, modulesPerSide, type EcLevel } from './qr-spec';
import type { TestCode } from './payload';

export const PAGE = { width: 210, height: 297, margin: 10, header: 14, label: 4 } as const;
const AREA_WIDTH = PAGE.width - 2 * PAGE.margin;
const AREA_HEIGHT = PAGE.height - 2 * PAGE.margin - PAGE.header;

export interface TestPlan {
  versions: number[];
  modulesUm: number[];
  ec: EcLevel;
  copies: number;
}

export interface Placed {
  code: TestCode;
  x: number;
  y: number;
  /** Edge length including the quiet zone. */
  size: number;
}

export interface Layout {
  pages: Placed[][];
  /** Combinations that do not fit on a page. */
  tooLarge: TestCode[];
}

export function outerSize(version: number, moduleUm: number): number {
  return ((modulesPerSide(version) + 2 * QUIET_ZONE) * moduleUm) / 1000;
}

/** Payload in bytes on an A4 page that consists only of this combination. */
export function bytesPerPage(version: number, moduleUm: number, ec: EcLevel): number {
  const size = outerSize(version, moduleUm);
  const count = Math.floor(AREA_WIDTH / size) * Math.floor(AREA_HEIGHT / (size + PAGE.label));
  return count * byteCapacity(version, ec);
}

/** Packs row by row, large codes first. */
export function layoutPlan(plan: TestPlan): Layout {
  const codes: TestCode[] = [];
  for (const version of plan.versions) {
    for (const moduleUm of plan.modulesUm) {
      for (let copy = 0; copy < plan.copies; copy++) {
        codes.push({ version, moduleUm, ec: plan.ec, copy, copies: plan.copies });
      }
    }
  }
  const sizeOf = (c: TestCode) => outerSize(c.version, c.moduleUm);
  codes.sort((a, b) => sizeOf(b) - sizeOf(a));

  const tooLarge: TestCode[] = [];
  const pages: { codes: Placed[]; rows: { y: number; height: number; used: number }[]; used: number }[] = [];

  for (const code of codes) {
    const size = sizeOf(code);
    const height = size + PAGE.label;
    if (size > AREA_WIDTH || height > AREA_HEIGHT) {
      tooLarge.push(code);
      continue;
    }
    let placed = false;
    for (const page of pages) {
      let row = page.rows.find((r) => r.height >= height && r.used + size <= AREA_WIDTH);
      if (!row && page.used + height <= AREA_HEIGHT) {
        row = { y: page.used, height, used: 0 };
        page.rows.push(row);
        page.used += height;
      }
      if (row) {
        page.codes.push({ code, size, x: PAGE.margin + row.used, y: PAGE.margin + PAGE.header + row.y });
        row.used += size;
        placed = true;
        break;
      }
    }
    if (!placed) {
      pages.push({
        codes: [{ code, size, x: PAGE.margin, y: PAGE.margin + PAGE.header }],
        rows: [{ y: 0, height, used: size }],
        used: height,
      });
    }
  }
  return { pages: pages.map((p) => p.codes), tooLarge };
}
