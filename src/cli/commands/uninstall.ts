// ---------------------------------------------------------------------------
// uninstall command
// ---------------------------------------------------------------------------

import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { codexPaths } from '../../shared/paths.js';

const SENTINEL_START = '# >>> gpt-context-mem >>>';
const SENTINEL_END = '# <<< gpt-context-mem <<<';

export async function run(): Promise<void> {
  // 1. Stop worker if running
  try {
    await fetch('http://127.0.0.1:37788/shutdown', { method: 'POST' });
  } catch {
    // Worker not running — ignore
  }

  // 2. Remove sentinel block from config.toml
  if (existsSync(codexPaths.configToml)) {
    let content = readFileSync(codexPaths.configToml, 'utf8');
    if (content.includes(SENTINEL_START) && content.includes(SENTINEL_END)) {
      const before = content.slice(0, content.indexOf(SENTINEL_START));
      const after = content.slice(content.indexOf(SENTINEL_END) + SENTINEL_END.length);
      content = (before.trimEnd() + '\n' + after.trimStart()).trim();
      if (content.length > 0) content += '\n';
      writeFileSync(codexPaths.configToml, content, 'utf8');
      console.log(`✓ removed gpt-context-mem block from ${codexPaths.configToml}`);
    }
  }

  // 3. Remove hooks directory
  if (existsSync(codexPaths.hooksDir)) {
    rmSync(codexPaths.hooksDir, { recursive: true, force: true });
    console.log(`✓ removed ${codexPaths.hooksDir}`);
  }

  console.log('gpt-context-mem uninstalled. Data preserved at ~/.gpt-context-mem/');
}
