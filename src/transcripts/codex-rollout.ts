import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RolloutEntry {
  type: string;
  role?: string;
  content?: string | ContentPart[];
  [key: string]: unknown;
}

interface ContentPart {
  type?: string;
  text?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// parseRolloutFile
// ---------------------------------------------------------------------------

export function parseRolloutFile(filePath: string): RolloutEntry[] {
  const raw = readFileSync(filePath, 'utf8');
  const entries: RolloutEntry[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      entries.push(JSON.parse(trimmed) as RolloutEntry);
    } catch {
      // Skip malformed lines
    }
  }
  return entries;
}

// ---------------------------------------------------------------------------
// extractLastAssistantMessage
// ---------------------------------------------------------------------------

export function extractLastAssistantMessage(entries: RolloutEntry[]): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.role !== 'assistant') continue;

    const content = entry.content;
    if (typeof content === 'string') {
      return content || null;
    }
    if (Array.isArray(content)) {
      // Concatenate all text parts
      const text = content
        .map((part) => {
          if (typeof part === 'string') return part;
          if (typeof part === 'object' && part !== null && typeof part.text === 'string') {
            return part.text;
          }
          return '';
        })
        .join('')
        .trim();
      return text || null;
    }
  }
  return null;
}
