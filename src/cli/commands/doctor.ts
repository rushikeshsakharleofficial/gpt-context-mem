// ---------------------------------------------------------------------------
// doctor command — diagnostic report
// ---------------------------------------------------------------------------

import { spawnSync } from 'node:child_process';
import { existsSync, accessSync, constants, readFileSync } from 'node:fs';
import { paths, codexPaths } from '../../shared/paths.js';

const SENTINEL_START = '# >>> gpt-context-mem >>>';

const CHECK = '✓';
const CROSS = '✗';
const WARN  = '⚠';

interface CheckResult {
  label: string;
  ok: boolean;
  detail: string;
  critical: boolean;
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function checkWorker(): Promise<{ running: boolean; pid?: number }> {
  try {
    const res = await fetch('http://127.0.0.1:37788/healthz');
    if (!res.ok) return { running: false };
    const data = await res.json() as { pid?: number };
    return { running: true, pid: data.pid };
  } catch {
    return { running: false };
  }
}

export async function run(): Promise<void> {
  const results: CheckResult[] = [];

  // 1. codex binary
  const codexCheck = spawnSync('which', ['codex'], { encoding: 'utf8' });
  const codexFound = codexCheck.status === 0 && !!codexCheck.stdout.trim();
  results.push({
    label: 'codex binary',
    ok: codexFound,
    detail: codexFound ? `found at ${codexCheck.stdout.trim()}` : 'NOT FOUND',
    critical: false,
  });

  // 2. OPENAI_API_KEY
  let apiKeyOk = false;
  let apiKeyDetail = 'NOT SET';
  if (process.env['OPENAI_API_KEY']) {
    apiKeyOk = true;
    apiKeyDetail = 'set in env';
  } else if (existsSync(paths.env)) {
    try {
      const envContent = readFileSync(paths.env, 'utf8');
      if (envContent.includes('OPENAI_API_KEY=')) {
        apiKeyOk = true;
        apiKeyDetail = `found in ${paths.env}`;
      }
    } catch {
      // ignore
    }
  }
  results.push({
    label: 'OPENAI_API_KEY',
    ok: apiKeyOk,
    detail: apiKeyDetail,
    critical: true,
  });

  // 3. config.toml
  const configExists = existsSync(codexPaths.configToml);
  let configDetail = configExists ? 'exists' : 'missing';
  let sentinelPresent = false;
  if (configExists) {
    try {
      const content = readFileSync(codexPaths.configToml, 'utf8');
      sentinelPresent = content.includes(SENTINEL_START);
      configDetail += sentinelPresent
        ? ' · sentinel block: present'
        : ' · sentinel block: MISSING';
    } catch {
      configDetail += ' · could not read';
    }
  }
  results.push({
    label: '~/.codex/config.toml',
    ok: configExists && sentinelPresent,
    detail: configDetail,
    critical: true,
  });

  // 4. Hook scripts
  const hookScripts = ['session-start.sh', 'user-prompt.sh', 'post-tool.sh', 'stop.sh'];
  const missingHooks: string[] = [];
  for (const script of hookScripts) {
    const scriptPath = `${codexPaths.hooksDir}/${script}`;
    if (!existsSync(scriptPath) || !isExecutable(scriptPath)) {
      missingHooks.push(script);
    }
  }
  results.push({
    label: 'hook scripts',
    ok: missingHooks.length === 0,
    detail:
      missingHooks.length === 0
        ? `all 4 scripts exist and are executable`
        : `missing: ${missingHooks.join(', ')}`,
    critical: false,
  });

  // 5. DB
  const dbExists = existsSync(paths.db);
  results.push({
    label: 'database',
    ok: dbExists,
    detail: dbExists ? `reachable at ${paths.db}` : `missing at ${paths.db}`,
    critical: false,
  });

  // 6. Worker
  const workerStatus = await checkWorker();
  results.push({
    label: 'worker daemon',
    ok: workerStatus.running,
    detail: workerStatus.running
      ? `running (pid ${workerStatus.pid})`
      : 'not running',
    critical: false,
  });

  // Print report
  console.log('\ngpt-context-mem diagnostic report\n');
  for (const r of results) {
    const icon = r.ok ? CHECK : (r.critical ? CROSS : WARN);
    console.log(`  ${icon} ${r.label}: ${r.detail}`);
  }
  console.log();

  // Determine exit code
  const anyFailed = results.some((r) => r.critical && !r.ok);
  process.exit(anyFailed ? 1 : 0);
}
