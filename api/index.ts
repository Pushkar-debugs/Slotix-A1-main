import type { IncomingMessage, ServerResponse } from 'node:http';
import 'dotenv/config';
import express, { type Express } from 'express';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../src/db/schema.ts';

const app: Express = express();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || '',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 5000,
});

const db = drizzle(pool, { schema });

app.get('/api/health', async (req, res) => {
  try {
    const result = await db.execute(schema.__esm ?? null);
    res.json({ status: 'ok', message: 'drizzle + schema loaded' });
  } catch (err) {
    res.json({ status: 'warn', message: 'drizzle imported', error: err instanceof Error ? err.message : String(err) });
  }
});

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req, res);
}
