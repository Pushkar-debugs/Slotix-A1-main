import type { IncomingMessage, ServerResponse } from 'node:http';

// Minimal Vercel serverless function for testing
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ status: 'ok', message: 'Slotix API is running' }));
}
