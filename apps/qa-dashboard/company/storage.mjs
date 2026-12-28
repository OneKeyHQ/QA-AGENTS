import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { initialCompanyFolders } from '../backend.mjs';

export function openStorage(path) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  db.exec('CREATE TABLE IF NOT EXISTS qa_schema_migrations (name TEXT PRIMARY KEY NOT NULL)');
  for (const name of readdirSync(new URL('../drizzle', import.meta.url)).filter(f => /^\d+.*\.sql$/.test(f)).sort()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!db.prepare('SELECT name FROM qa_schema_migrations WHERE name=?').get(name)) {
        db.exec(readFileSync(new URL('../drizzle/' + name, import.meta.url), 'utf8'));
        db.prepare('INSERT INTO qa_schema_migrations(name) VALUES(?)').run(name);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); db.close(); throw error; }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS qa_company_oauth_flows (
      state_hash TEXT PRIMARY KEY NOT NULL, browser_hash TEXT NOT NULL, verifier TEXT NOT NULL,
      nonce TEXT NOT NULL, return_to TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS qa_company_identities (
      google_sub TEXT PRIMARY KEY NOT NULL, member_id TEXT UNIQUE NOT NULL,
      email TEXT NOT NULL, name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS qa_company_sessions (
      token_hash TEXT PRIMARY KEY NOT NULL, google_sub TEXT NOT NULL,
      created_at INTEGER NOT NULL, touched_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      absolute_expires_at INTEGER NOT NULL,
      FOREIGN KEY (google_sub) REFERENCES qa_company_identities(google_sub)
    );
    CREATE INDEX IF NOT EXISTS qa_company_sessions_expiry ON qa_company_sessions(expires_at);
  `);
  // Initialize a genuinely empty company instance with the owner-approved directory structure.
  // A migrated database already has a tree and is never overwritten.
  db.exec('BEGIN IMMEDIATE');
  try {
    const hasTree=db.prepare("SELECT 1 FROM qa_library_tree WHERE id='tree'").get();
    const hasExisting=db.prepare('SELECT EXISTS(SELECT 1 FROM runs) OR EXISTS(SELECT 1 FROM qa_library_cases) AS present').get().present;
    if(!hasTree&&!hasExisting){
      db.prepare("INSERT INTO qa_library_tree VALUES('tree',?,1)").run(JSON.stringify(initialCompanyFolders()));
    }
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');db.close();throw e}
  // Same prepared-statement and atomic batch interface as the current D1 worker.
  const DB = {
    prepare(sql) {
      const make = (args = []) => ({
        sql, args,
        bind(...next) { return make(next); },
        async first() { return db.prepare(sql).get(...args) || null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { return db.prepare(sql).run(...args); },
      });
      return make();
    },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(s => ({ results: db.prepare(s.sql).all(...s.args) }));
        db.exec('COMMIT'); return results;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  return { DB, db, close: () => db.close() };
}
