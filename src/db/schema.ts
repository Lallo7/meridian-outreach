import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DB_PATH } from "../config.js";

export function openDatabase(dbPath = DB_PATH): DatabaseSync {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      niche TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      group_type TEXT NOT NULL DEFAULT 'no_site',
      website TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      email_source TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      hours TEXT NOT NULL DEFAULT '',
      services_json TEXT NOT NULL DEFAULT '[]',
      review_quotes_json TEXT NOT NULL DEFAULT '[]',
      rating REAL,
      review_count INTEGER,
      latest_review_date TEXT NOT NULL DEFAULT '',
      maps_rank INTEGER,
      proof_link TEXT NOT NULL DEFAULT '',
      proof_local_dir TEXT NOT NULL DEFAULT '',
      competitor_name TEXT NOT NULL DEFAULT '',
      competitor_website TEXT NOT NULL DEFAULT '',
      visible_problem TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'discovered',
      follow_up_count INTEGER NOT NULL DEFAULT 0,
      next_action_date TEXT NOT NULL DEFAULT '',
      call_notes TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      date_checked TEXT NOT NULL DEFAULT '',
      audit_json TEXT NOT NULL DEFAULT '{}',
      notion_page_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_leads_city_niche ON leads(niche, city, country);
    CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
    CREATE INDEX IF NOT EXISTS idx_leads_next_action ON leads(next_action_date);

    CREATE TABLE IF NOT EXISTS do_not_contact (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      domain TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'opted_out',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_dnc_email ON do_not_contact(email);
    CREATE INDEX IF NOT EXISTS idx_dnc_phone ON do_not_contact(phone);
    CREATE INDEX IF NOT EXISTS idx_dnc_domain ON do_not_contact(domain);

    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_key TEXT NOT NULL UNIQUE,
      niche TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      total_found INTEGER NOT NULL DEFAULT 0,
      qualified_count INTEGER NOT NULL DEFAULT 0,
      no_site_count INTEGER NOT NULL DEFAULT 0,
      weak_site_count INTEGER NOT NULL DEFAULT 0,
      decent_site_count INTEGER NOT NULL DEFAULT 0,
      drafts_ready INTEGER NOT NULL DEFAULT 0,
      phone_only_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe incremental migrations for existing local SQLite databases
  const cols = (db.prepare(`PRAGMA table_info(leads)`).all() as Array<{ name: string }>).map((c) => c.name);
  if (!cols.includes("opportunity_score")) {
    db.exec(`ALTER TABLE leads ADD COLUMN opportunity_score INTEGER NOT NULL DEFAULT 50;`);
  }
  if (!cols.includes("call_prep")) {
    db.exec(`ALTER TABLE leads ADD COLUMN call_prep TEXT NOT NULL DEFAULT '';`);
  }

  return db;
}
