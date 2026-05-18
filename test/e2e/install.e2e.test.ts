import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createTempHomes, type TempHomes } from './helpers/temp-home.js';
import { runCli } from './helpers/codex-sandbox.js';

// ---------------------------------------------------------------------------
// Shared env builder
// ---------------------------------------------------------------------------
function buildEnv(homes: TempHomes, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    CODEX_HOME: homes.codexHome,
    GPT_CONTEXT_MEM_HOME: homes.dataHome,
    // Provide a fake API key so the installer doesn't prompt interactively
    OPENAI_API_KEY: 'test-key-e2e-install',
    // Suppress color output for easier assertions
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function hookScriptPaths(homes: TempHomes): string[] {
  const hooksDir = join(homes.codexHome, 'hooks', 'gpt-context-mem');
  return [
    join(hooksDir, 'session-start.sh'),
    join(hooksDir, 'user-prompt.sh'),
    join(hooksDir, 'post-tool.sh'),
    join(hooksDir, 'stop.sh'),
  ];
}

function isExecutable(filePath: string): boolean {
  try {
    const mode = statSync(filePath).mode;
    // Check owner execute bit (0o100)
    return (mode & 0o100) !== 0;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('install E2E', () => {
  let homes: TempHomes;

  beforeEach(() => {
    homes = createTempHomes();
  });

  afterEach(() => {
    homes.cleanup();
  });

  it('creates all 4 hook scripts and makes them executable', () => {
    const env = buildEnv(homes);
    const result = runCli(['install'], env);

    // Install should exit 0 (even if worker didn't start in time)
    expect(result.exitCode).toBe(0);

    const scripts = hookScriptPaths(homes);
    for (const scriptPath of scripts) {
      expect(existsSync(scriptPath), `Expected ${scriptPath} to exist`).toBe(true);
      expect(isExecutable(scriptPath), `Expected ${scriptPath} to be executable`).toBe(true);
    }
  });

  it('patches config.toml with sentinel block', () => {
    const env = buildEnv(homes);
    runCli(['install'], env);

    const configPath = join(homes.codexHome, 'config.toml');
    expect(existsSync(configPath)).toBe(true);

    const content = readFileSync(configPath, 'utf8');
    expect(content).toContain('# >>> gpt-context-mem >>>');
    expect(content).toContain('# <<< gpt-context-mem <<<');
  });

  it('is idempotent — sentinel block appears exactly once after two installs', () => {
    const env = buildEnv(homes);
    runCli(['install'], env);
    runCli(['install'], env);

    const configPath = join(homes.codexHome, 'config.toml');
    const content = readFileSync(configPath, 'utf8');

    const sentinelStart = '# >>> gpt-context-mem >>>';
    const count = content.split(sentinelStart).length - 1;
    expect(count).toBe(1);
  });

  it('creates settings.json in GPT_CONTEXT_MEM_HOME', () => {
    const env = buildEnv(homes);
    runCli(['install'], env);

    const settingsPath = join(homes.dataHome, 'settings.json');
    expect(existsSync(settingsPath)).toBe(true);

    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(settings).toHaveProperty('observer');
    expect(settings).toHaveProperty('worker');
  });

  it('creates SQLite DB in GPT_CONTEXT_MEM_HOME', () => {
    const env = buildEnv(homes);
    runCli(['install'], env);

    const dbPath = join(homes.dataHome, 'gpt-context-mem.db');
    expect(existsSync(dbPath)).toBe(true);
  });

  it('uninstall removes sentinel block from config.toml', () => {
    const env = buildEnv(homes);
    runCli(['install'], env);

    // Verify sentinel is present
    const configPath = join(homes.codexHome, 'config.toml');
    expect(readFileSync(configPath, 'utf8')).toContain('# >>> gpt-context-mem >>>');

    // Now uninstall
    runCli(['uninstall'], env);

    const contentAfter = readFileSync(configPath, 'utf8');
    expect(contentAfter).not.toContain('# >>> gpt-context-mem >>>');
    expect(contentAfter).not.toContain('# <<< gpt-context-mem <<<');
  });

  it('uninstall removes hook scripts directory', () => {
    const env = buildEnv(homes);
    runCli(['install'], env);

    const hooksDir = join(homes.codexHome, 'hooks', 'gpt-context-mem');
    expect(existsSync(hooksDir)).toBe(true);

    runCli(['uninstall'], env);

    expect(existsSync(hooksDir)).toBe(false);
  });
});
