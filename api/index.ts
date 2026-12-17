import type { IncomingMessage, ServerResponse } from 'node:http';
import 'dotenv/config';
import express, { type Express } from 'express';
import { Pool } from 'pg';

const app: Express = express();

// Test pg import and pool creation
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || '',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 3000,
});

app.get('/api/health', async (req, res) => {
  try {
    const result = await pool.query('SELECT 1 as test');
    res.json({ status: 'ok', message: 'pg + DB connected', test: result.rows[0].test });
  } catch (err) {
    res.json({ status: 'warn', message: 'pg imported but DB not reachable', error: err instanceof Error ? err.message : String(err) });
  }
});

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req, res);
}
