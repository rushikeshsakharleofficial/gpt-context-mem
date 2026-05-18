// ---------------------------------------------------------------------------
// install command — interactive installer for gpt-context-mem
// ---------------------------------------------------------------------------

import { intro, outro, text, spinner, isCancel, cancel } from '@clack/prompts';
import pc from 'picocolors';
import { spawnSync, spawn } from 'node:child_process';
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  chmodSync,
  readFileSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { paths, codexPaths } from '../../shared/paths.js';
import { getDb, closeDb } from '../../storage/db.js';

// ---------------------------------------------------------------------------
// Sentinel markers for config.toml patching
// ---------------------------------------------------------------------------

const SENTINEL_START = '# >>> gpt-context-mem >>>';
const SENTINEL_END = '# <<< gpt-context-mem <<<';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getCliPath(): string {
  // dist/cli/index.js — resolve from compiled location
  return fileURLToPath(new URL('../../cli/index.js', import.meta.url));
}

function buildHooksBlock(hooksDir: string): string {
  const s = (name: string) => `${hooksDir}/${name}.sh`;
  return `${SENTINEL_START}
[[hooks.SessionStart]]
[[hooks.SessionStart.hooks]]
type = "command"
command = "${s('session-start')}"
timeout = 10
statusMessage = "Loading memory..."

[[hooks.UserPromptSubmit]]
[[hooks.UserPromptSubmit.hooks]]
type = "command"
command = "${s('user-prompt')}"
timeout = 5

[[hooks.PostToolUse]]
[[hooks.PostToolUse.hooks]]
type = "command"
command = "${s('post-tool')}"
timeout = 5

[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = "${s('stop')}"
timeout = 15
${SENTINEL_END}`;
}

function patchToml(tomlPath: string, block: string): void {
  let content = existsSync(tomlPath) ? readFileSync(tomlPath, 'utf8') : '';

  if (content.includes(SENTINEL_START) && content.includes(SENTINEL_END)) {
    // Replace existing sentinel block
    const before = content.slice(0, content.indexOf(SENTINEL_START));
    const after = content.slice(content.indexOf(SENTINEL_END) + SENTINEL_END.length);
    content = before.trimEnd() + '\n\n' + block + '\n' + after.trimStart();
  } else {
    // Append
    content = content.trimEnd();
    if (content.length > 0) content += '\n\n';
    content += block + '\n';
  }

  writeFileSync(tomlPath, content, 'utf8');
}

async function pollHealthz(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch('http://127.0.0.1:37788/healthz');
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

// ---------------------------------------------------------------------------
// run
// ---------------------------------------------------------------------------

export async function run(): Promise<void> {
  intro(pc.bold('gpt-context-mem install'));

  // 1. Detect codex binary
  const codexCheck = spawnSync('which', ['codex'], { encoding: 'utf8' });
  if (codexCheck.status !== 0 || !codexCheck.stdout.trim()) {
    console.error(pc.red('✗ codex binary not found in PATH. Install Codex CLI first.'));
    process.exit(1);
  }
  console.log(pc.green(`✓ codex found: ${codexCheck.stdout.trim()}`));

  // 2. Ensure CODEX_HOME dir exists
  mkdirSync(codexPaths.home, { recursive: true });

  // 3. Ensure hooks directory exists
  mkdirSync(codexPaths.hooksDir, { recursive: true });

  // 4. Write launcher scripts
  const cliPath = getCliPath();

  const hookEvents: Array<{ file: string; event: string }> = [
    { file: 'session-start.sh', event: 'session-start' },
    { file: 'user-prompt.sh',   event: 'user-prompt' },
    { file: 'post-tool.sh',     event: 'post-tool' },
    { file: 'stop.sh',          event: 'stop' },
  ];

  for (const { file, event } of hookEvents) {
    const scriptPath = `${codexPaths.hooksDir}/${file}`;
    const scriptContent = `#!/usr/bin/env bash\nexec node "${cliPath}" hook ${event}\n`;
    try {
      writeFileSync(scriptPath, scriptContent, 'utf8');
      chmodSync(scriptPath, 0o755);
    } catch (err) {
      console.error(pc.red(`Failed to write hook script ${scriptPath}: ${err instanceof Error ? err.message : String(err)}`));
      process.exit(1);
    }
  }
  console.log(pc.green(`✓ hook scripts written to ${codexPaths.hooksDir}`));

  // 5. Patch ~/.codex/config.toml
  const hooksBlock = buildHooksBlock(codexPaths.hooksDir);
  try {
    patchToml(codexPaths.configToml, hooksBlock);
  } catch (err) {
    console.error(pc.red(`Failed to patch ${codexPaths.configToml}: ${err instanceof Error ? err.message : String(err)}`));
    process.exit(1);
  }
  console.log(pc.green(`✓ patched ${codexPaths.configToml}`));

  // 6. Verify OPENAI_API_KEY
  let apiKey = process.env['OPENAI_API_KEY'];
  if (!apiKey) {
    const answer = await text({
      message: 'OPENAI_API_KEY is not set. Enter your key (or leave blank to skip):',
      placeholder: 'sk-...',
    });
    if (isCancel(answer)) {
      cancel('Installation cancelled.');
      process.exit(0);
    }
    if (answer && String(answer).trim()) {
      apiKey = String(answer).trim();
    }
  }

  if (apiKey) {
    mkdirSync(paths.dataHome, { recursive: true });
    writeFileSync(paths.env, `OPENAI_API_KEY=${apiKey}\n`, 'utf8');
    chmodSync(paths.env, 0o600);
    console.log(pc.green(`✓ API key saved to ${paths.env}`));
  } else {
    console.log(pc.yellow('⚠ OPENAI_API_KEY not set — observer features will be disabled'));
  }

  // 7. Init DB
  getDb();
  closeDb();
  console.log(pc.green(`✓ database initialised at ${paths.db}`));

  // 8. Write settings.json if not present
  if (!existsSync(paths.settings)) {
    const defaultSettings = {
      observer: { provider: 'openai', model: 'gpt-4o-mini', max_tokens: 2048 },
      context: { max_tokens_inject: 4000, summary_after_prompts: 25 },
      worker: { port: 37788, host: '127.0.0.1' },
      compaction: { threshold_pct: 80 },
    };
    writeFileSync(paths.settings, JSON.stringify(defaultSettings, null, 2) + '\n', 'utf8');
    console.log(pc.green(`✓ settings written to ${paths.settings}`));
  }

  // 9. Start worker
  const s = spinner();
  s.start('Starting worker daemon…');

  const workerProc = spawn('node', [cliPath, 'worker', 'start'], {
    detached: true,
    stdio: 'ignore',
  });
  workerProc.unref();

  const up = await pollHealthz(5000);
  if (up) {
    s.stop(pc.green('✓ worker daemon started'));
  } else {
    s.stop(pc.yellow('⚠ worker did not respond within 5s — it may still be starting'));
  }

  outro(pc.green('✓ gpt-context-mem installed — run `codex` to start using it'));
}
