/** Applies database migrations to the Postgres server in DATABASE_URL (runs during the Vercel build). */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL;

if (!url) {
  if (process.env.VERCEL) {
    console.error("\nNo DATABASE_URL found. Add a Neon Postgres database to the Vercel project, then redeploy.\n");
    process.exit(1);
  }
  console.log("No DATABASE_URL set, skipping migrations (local development migrates automatically).");
  process.exit(0);
}

const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
await migrate(drizzle(client), { migrationsFolder: "drizzle" });
await client.end();
console.log("Database is up to date.");
