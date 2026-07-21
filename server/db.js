import { DatabaseSync } from "node:sqlite";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import bcrypt from "bcryptjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, "cortex.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('agent','admin'))
  );

  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    type_document TEXT NOT NULL,
    nom TEXT,
    date TEXT,
    numero_acte TEXT,
    commune TEXT,
    resume TEXT,
    thumb TEXT,
    incomplet INTEGER NOT NULL DEFAULT 0,
    doublon_possible INTEGER NOT NULL DEFAULT 0,
    anonymise INTEGER NOT NULL DEFAULT 0,
    verified_by TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_documents_nom ON documents(nom);
  CREATE INDEX IF NOT EXISTS idx_documents_type ON documents(type_document);
`);

// Seed default accounts on first run only.
const userCount = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
if (userCount === 0) {
  const insert = db.prepare(
    "INSERT INTO users (id, username, password_hash, role) VALUES (@id, @username, @password_hash, @role)"
  );
  insert.run({ id: "u_admin", username: "admin", password_hash: bcrypt.hashSync("admin123", 10), role: "admin" });
  insert.run({ id: "u_agent", username: "agent", password_hash: bcrypt.hashSync("agent123", 10), role: "agent" });
  console.log("Comptes par défaut créés → admin / admin123 (administrateur) et agent / agent123 (agent). Change ces mots de passe.");
}

export default db;
