import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distCliPath = join(__dirname, '../../../dist/cli/index.js');

// Run the compiled CLI synchronously and return stdout+stderr+exit code
export function runCli(args: string[], env: NodeJS.ProcessEnv = {}): {
  stdout: string;
  stderr: string;
  exitCode: number;
} {
  const result = spawnSync('node', [distCliPath, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 30_000,
  });
  return {
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    exitCode: result.status ?? 1,
  };
}

// Invoke a hook by piping JSON to the hook CLI
export function runHook(event: string, hookInput: object, env: NodeJS.ProcessEnv = {}): {
  output: object | null;
  exitCode: number;
  stdout: string;
  stderr: string;
} {
  const result = spawnSync('node', [distCliPath, 'hook', event], {
    input: JSON.stringify(hookInput),
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 15_000,
  });
  let output: object | null = null;
  try { output = JSON.parse(result.stdout); } catch { /* ignore */ }
  return {
    output,
    exitCode: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}
