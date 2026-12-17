import type { IncomingMessage, ServerResponse } from 'node:http';
import 'dotenv/config';
import express, { type Express } from 'express';

const app: Express = express();
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Express is running' });
});

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req, res);
}
