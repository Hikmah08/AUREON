import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closePool, getPool, withTransaction } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "migrations");

async function ensureMigrationsTable() {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function getAppliedVersions(): Promise<string[]> {
  await ensureMigrationsTable();
  const res = await getPool().query<{ version: string }>(
    "SELECT version FROM schema_migrations ORDER BY version ASC",
  );
  return res.rows.map((row) => row.version);
}

async function migrateUp() {
  const applied = new Set(await getAppliedVersions());
  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((file) => file.endsWith(".sql") && !file.endsWith(".down.sql"))
    .sort();

  let count = 0;
  for (const file of files) {
    const version = file.replace(/\.sql$/, "");
    if (applied.has(version)) continue;

    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version) VALUES ($1)",
        [version],
      );
    });
    console.log(`Applied migration: ${version}`);
    count++;
  }

  console.log(count === 0 ? "No pending migrations." : `Applied ${count} migration(s).`);
}

async function migrateDown() {
  const applied = await getAppliedVersions();
  const latest = applied.at(-1);
  if (!latest) {
    console.log("No applied migrations to roll back.");
    return;
  }

  const downFile = path.join(MIGRATIONS_DIR, `${latest}.down.sql`);
  const sql = await fs.readFile(downFile, "utf8");
  await withTransaction(async (client) => {
    await client.query(sql);
    await client.query("DELETE FROM schema_migrations WHERE version = $1", [latest]);
  });
  console.log(`Rolled back migration: ${latest}`);
}

async function status() {
  const applied = new Set(await getAppliedVersions());
  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((file) => file.endsWith(".sql") && !file.endsWith(".down.sql"))
    .sort();

  for (const file of files) {
    const version = file.replace(/\.sql$/, "");
    console.log(`${applied.has(version) ? "[APPLIED]" : "[PENDING]"} ${version}`);
  }
}

const command = process.argv[2] ?? "status";
try {
  if (command === "up") {
    await migrateUp();
  } else if (command === "down") {
    await migrateDown();
  } else if (command === "status") {
    await status();
  } else {
    throw new Error(`Unknown command "${command}". Use: up | down | status`);
  }
} finally {
  await closePool();
}
