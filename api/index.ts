import type { IncomingMessage, ServerResponse } from 'node:http';
import 'dotenv/config';
import express, { type Express } from 'express';
import { Pool } from 'pg';

// Test firebase-admin import
import { adminAuth } from '../src/lib/firebase-admin.ts';

const app: Express = express();

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'firebase-admin loaded' });
});

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req, res);
}
