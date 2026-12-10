import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let db: DatabaseSync | undefined;

export function defaultDbPath(): string {
  const fromEnv = process.env.LAB_DB_PATH?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.resolve(process.cwd(), "data", "lab.sqlite");
}

/** Open (or reuse) the SQLite file used for campaign persistence. */
export function getDb(dbPath = defaultDbPath()): DatabaseSync {
  if (db && dbPath === defaultDbPath()) return db;
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const opened = new DatabaseSync(dbPath);
  opened.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY NOT NULL,
      build_key TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_campaigns_updated_at ON campaigns(updated_at);
  `);
  if (dbPath === defaultDbPath()) db = opened;
  return opened;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined;
  }
}
