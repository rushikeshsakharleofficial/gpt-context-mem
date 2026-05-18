import { readFileSync, existsSync } from 'node:fs';
import { paths } from './paths.js';

// ---------------------------------------------------------------------------
// Config types
// ---------------------------------------------------------------------------

export interface Config {
  observer: { provider: string; model: string; max_tokens: number };
  context: { max_tokens_inject: number; summary_after_prompts: number };
  worker: { port: number; host: string };
  compaction: { threshold_pct: number };
}

const DEFAULTS: Config = {
  observer: { provider: 'openai', model: 'gpt-4o-mini', max_tokens: 2048 },
  context: { max_tokens_inject: 4000, summary_after_prompts: 25 },
  worker: { port: 37788, host: '127.0.0.1' },
  compaction: { threshold_pct: 80 },
};

// ---------------------------------------------------------------------------
// Deep merge helper
// ---------------------------------------------------------------------------

function deepMerge<T extends object>(base: T, override: Partial<T>): T {
  const result: T = { ...base };
  for (const key of Object.keys(override) as Array<keyof T>) {
    const overrideVal = override[key];
    const baseVal = base[key];
    if (
      overrideVal !== null &&
      overrideVal !== undefined &&
      typeof overrideVal === 'object' &&
      !Array.isArray(overrideVal) &&
      typeof baseVal === 'object' &&
      baseVal !== null &&
      !Array.isArray(baseVal)
    ) {
      result[key] = deepMerge(baseVal as object, overrideVal as object) as T[keyof T];
    } else if (overrideVal !== undefined) {
      result[key] = overrideVal as T[keyof T];
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// loadConfig
// ---------------------------------------------------------------------------

export function loadConfig(): Config {
  if (!existsSync(paths.settings)) {
    return DEFAULTS;
  }
  try {
    const raw = readFileSync(paths.settings, 'utf8');
    const parsed = JSON.parse(raw) as Partial<Config>;
    return deepMerge(DEFAULTS, parsed);
  } catch {
    return DEFAULTS;
  }
}
