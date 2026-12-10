import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let db: DatabaseSync | undefined;

export function defaultDbPath(): string {
  const fromEnv = process.env.LAB_DB_PATH?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.resolve(process.cwd(), "data", "lab.sqlite");
}

/**
 * Open (or reuse) the SQLite file used for campaign persistence.
 * build_key is NOT unique: the same Studio buildKey can have many versions
 * (feature branch vs main, multiple Actions runs).
 */
export function getDb(dbPath = defaultDbPath()): DatabaseSync {
  if (db && dbPath === defaultDbPath()) return db;
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const opened = new DatabaseSync(dbPath);
  opened.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY NOT NULL,
      build_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_campaigns_updated_at ON campaigns(updated_at);
    CREATE INDEX IF NOT EXISTS idx_campaigns_build_key ON campaigns(build_key);
  `);
  migrateBuildKeyUnique(opened);
  if (dbPath === defaultDbPath()) db = opened;
  return opened;
}

/** Drop legacy UNIQUE(build_key) so one buildKey can have many run/branch versions. */
function migrateBuildKeyUnique(opened: DatabaseSync): void {
  const cols = opened.prepare(`PRAGMA index_list('campaigns')`).all() as Array<{
    name: string;
    unique: number;
  }>;
  const hasUniqueBuildKey = cols.some((idx) => {
    if (!idx.unique) return false;
    const info = opened.prepare(`PRAGMA index_info('${idx.name}')`).all() as Array<{ name: string }>;
    return info.length === 1 && info[0]?.name === "build_key";
  });
  // Also detect UNIQUE constraint named via table schema (sqlite_autoindex_campaigns_1).
  const tableSql = (
    opened.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='campaigns'`).get() as
      | { sql: string }
      | undefined
  )?.sql;
  const schemaHasUnique =
    Boolean(tableSql && /build_key\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(tableSql)) ||
    Boolean(tableSql && /UNIQUE\s*\(\s*build_key\s*\)/i.test(tableSql));

  if (!hasUniqueBuildKey && !schemaHasUnique) return;

  opened.exec(`
    BEGIN;
    CREATE TABLE campaigns_v2 (
      id TEXT PRIMARY KEY NOT NULL,
      build_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO campaigns_v2 (id, build_key, payload, created_at, updated_at)
      SELECT id, build_key, payload, created_at, updated_at FROM campaigns;
    DROP TABLE campaigns;
    ALTER TABLE campaigns_v2 RENAME TO campaigns;
    CREATE INDEX IF NOT EXISTS idx_campaigns_updated_at ON campaigns(updated_at);
    CREATE INDEX IF NOT EXISTS idx_campaigns_build_key ON campaigns(build_key);
    COMMIT;
  `);
  console.log("[lab] migrated campaigns: dropped UNIQUE(build_key)");
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined;
  }
}
