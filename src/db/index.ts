import path from "node:path";
import fs from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

const globalStore = globalThis as unknown as { __messmateDb?: Promise<DB> };

export function getDb(): Promise<DB> {
  if (!globalStore.__messmateDb) {
    globalStore.__messmateDb = connect().catch((error) => {
      globalStore.__messmateDb = undefined;
      throw error;
    });
  }
  return globalStore.__messmateDb;
}

async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    // prepare:false is required for pooled (PgBouncer) connections such as Neon's.
    const client = postgres(url, { max: 5, prepare: false, idle_timeout: 20, connect_timeout: 15 });
    return drizzle(client, { schema }) as unknown as DB;
  }
  if (process.env.VERCEL) {
    throw new Error("DATABASE_URL is not set. Add a Postgres (Neon) database to this Vercel project.");
  }
  return createLocalDb(process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite"));
}

/** Embedded Postgres for local development and tests. Pass "memory://" for a throwaway one. */
export async function createLocalDb(dir: string): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (!dir.startsWith("memory://")) fs.mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db as unknown as DB;
}

/** Tests inject their own database. */
export function setDb(db: DB): void {
  globalStore.__messmateDb = Promise.resolve(db);
}
