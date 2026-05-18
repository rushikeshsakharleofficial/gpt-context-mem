#!/usr/bin/env node
import { normalizeInput, formatOutput } from './adapters/codex.js';

export async function runHook(
  event: 'session-start' | 'user-prompt' | 'post-tool' | 'stop',
): Promise<void> {
  let raw: unknown;
  try {
    const stdin = await readStdin();
    raw = JSON.parse(stdin || '{}');
  } catch {
    raw = {};
  }

  const input = normalizeInput(raw, event);

  let output: ReturnType<typeof formatOutput>;
  try {
    // Lazy-import handler to avoid loading all handlers when one is needed
    const { handle } = await import(`./handlers/${event}.js`);
    output = formatOutput(await handle(input));
  } catch {
    // Never block Codex — on any error, continue silently
    output = formatOutput({ continue: true });
  }

  process.stdout.write(JSON.stringify(output) + '\n');
}

async function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    const timer = setTimeout(() => { process.stdin.removeAllListeners(); resolve(data); }, 5000);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => { clearTimeout(timer); resolve(data); });
    process.stdin.on('error', () => { clearTimeout(timer); resolve(''); });
  });
}
