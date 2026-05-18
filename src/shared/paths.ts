import { homedir } from 'node:os';
import { join } from 'node:path';

const dataHome = process.env.GPT_CONTEXT_MEM_HOME ?? join(homedir(), '.gpt-context-mem');

export const paths = {
  dataHome,
  db: join(dataHome, 'gpt-context-mem.db'),
  settings: join(dataHome, 'settings.json'),
  env: join(dataHome, '.env'),
  workerPid: join(dataHome, 'worker.pid'),
  logs: join(dataHome, 'logs'),
  trash: join(dataHome, 'trash'),
} as const;

const codexHome = process.env.CODEX_HOME ?? join(homedir(), '.codex');

export const codexPaths = {
  home: codexHome,
  configToml: join(codexHome, 'config.toml'),
  hooksDir: join(codexHome, 'hooks', 'gpt-context-mem'),
} as const;
