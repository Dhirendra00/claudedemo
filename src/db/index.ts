import { neon, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzleWs, type NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}

const sql = neon(process.env.DATABASE_URL);

export const db = drizzle({ client: sql, schema });

export type DbTx = Parameters<Parameters<NeonDatabase<typeof schema>["transaction"]>[0]>[0];

/**
 * Runs `work` in one interactive transaction on the neon-serverless (WebSocket) driver; neon-http has none.
 * A new pool per call, closed afterwards: in serverless a WebSocket can't outlive the request that opened it.
 */
export async function dbTx<T>(work: (tx: DbTx) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    return await drizzleWs({ client: pool, schema }).transaction(work);
  } finally {
    await pool.end();
  }
}
