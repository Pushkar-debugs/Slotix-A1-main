import type { IncomingMessage, ServerResponse } from 'node:http';
import 'dotenv/config';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ status: 'ok', message: 'dotenv loaded' }));
}
