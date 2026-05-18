import pino from 'pino';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { paths } from './paths.js';

mkdirSync(paths.logs, { recursive: true });
const today = new Date().toISOString().split('T')[0];

export const logger = pino(
  { level: process.env.LOG_LEVEL ?? 'info' },
  pino.destination(join(paths.logs, `worker-${today}.log`))
);
