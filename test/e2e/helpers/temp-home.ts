import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface TempHomes {
  codexHome: string;       // temp ~/.codex replacement
  dataHome: string;        // temp ~/.gpt-context-mem replacement
  projectDir: string;      // temp project dir for E2E
  cleanup: () => void;
}

export function createTempHomes(): TempHomes {
  const codexHome = mkdtempSync(join(tmpdir(), 'gpm-codex-'));
  const dataHome = mkdtempSync(join(tmpdir(), 'gpm-data-'));
  const projectDir = mkdtempSync(join(tmpdir(), 'gpm-proj-'));
  return {
    codexHome,
    dataHome,
    projectDir,
    cleanup: () => {
      rmSync(codexHome, { recursive: true, force: true });
      rmSync(dataHome, { recursive: true, force: true });
      rmSync(projectDir, { recursive: true, force: true });
    },
  };
}

// Set env vars for a test run and return restore function
export function withTempEnv(homes: TempHomes): () => void {
  const orig = {
    CODEX_HOME: process.env.CODEX_HOME,
    GPT_CONTEXT_MEM_HOME: process.env.GPT_CONTEXT_MEM_HOME,
  };
  process.env.CODEX_HOME = homes.codexHome;
  process.env.GPT_CONTEXT_MEM_HOME = homes.dataHome;
  return () => {
    if (orig.CODEX_HOME === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = orig.CODEX_HOME;
    if (orig.GPT_CONTEXT_MEM_HOME === undefined) delete process.env.GPT_CONTEXT_MEM_HOME;
    else process.env.GPT_CONTEXT_MEM_HOME = orig.GPT_CONTEXT_MEM_HOME;
  };
}
