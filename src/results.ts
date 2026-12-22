import { decimal, t } from './i18n';
import { bytesPerPage, type TestPlan } from './layout';
import type { TestCode } from './payload';
import { byteCapacity, type EcLevel } from './qr-spec';

export interface Row {
  version: number;
  ec: EcLevel;
  moduleUm: number;
  copies: number;
  read: Set<number>;
  hits: number;
  /** Lowest resolution at which this combination was read. */
  minPx: number | null;
}

type Combo = Pick<Row, 'version' | 'ec' | 'moduleUm' | 'copies'>;

/** Collects which combinations have been read. */
export class Results {
  private rows = new Map<string, Row>();

  private row(c: Combo): Row {
    const key = `${c.version}/${c.ec}/${c.moduleUm}`;
    let row = this.rows.get(key);
    if (!row) {
      const { version, ec, moduleUm, copies } = c;
      row = { version, ec, moduleUm, copies, read: new Set(), hits: 0, minPx: null };
      this.rows.set(key, row);
    }
    return row;
  }

  /** Discards everything and enters the expected combinations as "missing". */
  reset(plan: TestPlan): void {
    this.rows.clear();
    for (const version of plan.versions) {
      for (const moduleUm of plan.modulesUm) {
        // What does not fit on A4 is not in the PDF either.
        if (bytesPerPage(version, moduleUm, plan.ec) === 0) continue;
        this.row({ version, moduleUm, ec: plan.ec, copies: plan.copies });
      }
    }
  }

  add(code: TestCode, pxPerModule: number): void {
    const row = this.row(code);
    row.copies = Math.max(row.copies, code.copies);
    row.read.add(code.copy);
    row.hits++;
    row.minPx = Math.min(row.minPx ?? Infinity, pxPerModule);
  }

  list(): Row[] {
    return [...this.rows.values()].sort(
      (a, b) => a.moduleUm - b.moduleUm || a.version - b.version || a.ec.localeCompare(b.ec),
    );
  }

  toCsv(camera: string): string {
    const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
    const lines = this.list().map((r) =>
      [
        r.version,
        r.ec,
        decimal(r.moduleUm / 1000, 2),
        byteCapacity(r.version, r.ec),
        bytesPerPage(r.version, r.moduleUm, r.ec),
        r.read.size,
        r.copies,
        r.hits,
        r.minPx === null ? '' : decimal(r.minPx, 2),
        quote(camera),
      ].join(';'),
    );
    return [
      t('QR version;Error correction;Module mm;Bytes per code;Bytes per page;Read;Copies;Hits;Min. pixels per module;Source'),
      ...lines,
    ].join('\r\n');
  }
}
