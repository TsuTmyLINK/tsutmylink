// D1 giả cho test: SQLite thật của Node (`node:sqlite`) chạy đúng các migration trong `migrations/`. Đủ API Worker dùng:
// prepare/bind/first/all/run, batch (một giao dịch, lỗi ⇒ rollback toàn lô), exec.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Gia = SQLInputValue;

function chuyen(v: unknown): Gia {
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (v === undefined) throw new Error('D1_TYPE_ERROR: undefined');
  return v as Gia;
}

class CauLenh {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    private readonly ts: Gia[] = [],
  ) {}
  bind(...ts: unknown[]): CauLenh {
    return new CauLenh(this.db, this.sql, ts.map(chuyen));
  }
  chay() {
    return this.db.prepare(this.sql).all(...this.ts) as Record<string, unknown>[];
  }
  first<T>(cot?: string): Promise<T | null> {
    try {
      const r = this.chay()[0];
      if (!r) return Promise.resolve(null);
      return Promise.resolve((cot ? r[cot] : r) as T);
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- khớp chữ ký D1PreparedStatement.all<T>
  all<T>(): Promise<{ results: T[]; success: true; meta: object }> {
    try {
      return Promise.resolve({ results: this.chay() as T[], success: true, meta: {} });
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }
  run(): Promise<{ success: true; meta: { changes: number } }> {
    try {
      const r = this.db.prepare(this.sql).run(...this.ts);
      return Promise.resolve({ success: true, meta: { changes: Number(r.changes) } });
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }
}

export interface D1Gia {
  d1: D1Database;
  sqlite: DatabaseSync;
}

export function taoD1(): D1Gia {
  const sqlite = new DatabaseSync(':memory:');
  const thuMuc = join(import.meta.dirname, '..', 'migrations');
  for (const f of readdirSync(thuMuc).filter((x) => x.endsWith('.sql')).sort()) sqlite.exec(readFileSync(join(thuMuc, f), 'utf8'));
  const d1 = {
    prepare: (sql: string) => new CauLenh(sqlite, sql),
    batch: (ds: CauLenh[]) => {
      sqlite.exec('BEGIN');
      try {
        const kq = ds.map((c) => ({ results: c.chay(), success: true, meta: {} }));
        sqlite.exec('COMMIT');
        return Promise.resolve(kq);
      } catch (e) {
        sqlite.exec('ROLLBACK');
        return Promise.reject(e instanceof Error ? e : new Error(String(e)));
      }
    },
    exec: (sql: string) => {
      sqlite.exec(sql);
      return Promise.resolve({ count: 1, duration: 0 });
    },
  };
  return { d1: d1 as unknown as D1Database, sqlite };
}
