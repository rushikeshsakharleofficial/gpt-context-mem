import { basename } from 'node:path';
import { encodingForModel } from 'js-tiktoken';
import {
  getRecentObservations,
  getLatestSummary,
  getRecentPrompts,
  type ObservationRow,
  type SummaryRow,
} from '../storage/queries.js';

// ---------------------------------------------------------------------------
// Token counting
// ---------------------------------------------------------------------------

const enc = encodingForModel('gpt-4o');

function countTokens(text: string): number {
  return enc.encode(text).length;
}

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface ContextOptions {
  cwd: string;
  maxTokens: number;        // budget for the entire block (default: 4000)
  observationLimit: number; // max observations to include (default: 30)
  promptExcerptLimit: number; // max user prompts to show as "Previously" (default: 3)
}

export interface BuiltContext {
  text: string;   // the rendered markdown block
  tokens: number; // actual token count
  empty: boolean; // true if no history found (cwd is new project)
}

// ---------------------------------------------------------------------------
// Type icons
// ---------------------------------------------------------------------------

const TYPE_ICONS: Record<string, string> = {
  code: '🔧',
  debug: '🐛',
  research: '🔍',
  config: '⚙️',
  test: '✅',
  refactor: '♻️',
  other: '📝',
};

function iconForType(type: string): string {
  return TYPE_ICONS[type] ?? TYPE_ICONS['other'];
}

// ---------------------------------------------------------------------------
// Date formatting
// ---------------------------------------------------------------------------

function formatDate(tsMs: number): string {
  // Produces e.g. "2024-05-18 14:30"
  const d = new Date(tsMs);
  const formatted = d.toLocaleString('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  // en-CA gives "2024-05-18, 14:30" — strip the comma
  return formatted.replace(',', '');
}

// ---------------------------------------------------------------------------
// Core builder
// ---------------------------------------------------------------------------

export function buildContext(options: ContextOptions): BuiltContext {
  const { cwd, maxTokens, observationLimit, promptExcerptLimit } = options;

  // 1. Load data from DB
  const observations = getRecentObservations(cwd, observationLimit);
  const latestSummary = getLatestSummary(cwd);

  // Load recent prompts for the latest session if summary exists
  const recentPrompts =
    latestSummary
      ? getRecentPrompts(latestSummary.session_id, promptExcerptLimit)
      : [];

  // 2. If no history at all, return empty
  if (observations.length === 0 && latestSummary === null) {
    return { text: '', tokens: 0, empty: true };
  }

  // 3. Build sections with token budget enforcement
  const projectName = basename(cwd);

  // Header
  const header = `## Project memory — ${projectName}\n\n`;
  let remaining = maxTokens - countTokens(header);

  // Timeline section
  let timelineText = '';
  if (observations.length > 0) {
    const sectionHeader = `### Timeline (${observations.length} recent activities)\n`;
    const sectionHeaderTokens = countTokens(sectionHeader);

    if (remaining > sectionHeaderTokens) {
      remaining -= sectionHeaderTokens;
      timelineText += sectionHeader;

      for (const obs of observations) {
        const dateStr = formatDate(obs.created_at);
        const icon = iconForType(obs.type);
        const line = `- ${dateStr} · ${icon} ${obs.title}\n`;
        const lineTokens = countTokens(line);
        if (remaining < lineTokens) break;
        timelineText += line;
        remaining -= lineTokens;
      }
      timelineText += '\n';
      remaining -= 1; // account for trailing newline token (approximate)
    }
  }

  // Summary section
  let summaryText = '';
  if (latestSummary !== null) {
    const dateStr = formatDate(latestSummary.created_at);
    const lines: string[] = [
      `### Latest session summary (${dateStr})\n`,
    ];
    if (latestSummary.requested) lines.push(`- **Requested:** ${latestSummary.requested}\n`);
    if (latestSummary.investigated) lines.push(`- **Investigated:** ${latestSummary.investigated}\n`);
    if (latestSummary.learned) lines.push(`- **Learned:** ${latestSummary.learned}\n`);
    if (latestSummary.completed) lines.push(`- **Completed:** ${latestSummary.completed}\n`);
    if (latestSummary.next_steps) lines.push(`- **Next steps:** ${latestSummary.next_steps}\n`);

    const candidate = lines.join('') + '\n';
    const candidateTokens = countTokens(candidate);
    if (remaining >= candidateTokens) {
      summaryText = candidate;
      remaining -= candidateTokens;
    }
  }

  // Previously section
  let previouslyText = '';
  if (recentPrompts.length > 0) {
    // prompts are ordered DESC (most recent first), show them in that order
    const lines = recentPrompts.map((p) => `> ${p.prompt}\n`);
    const candidate = `### Previously\n${lines.join('')}\n`;
    const candidateTokens = countTokens(candidate);
    if (remaining >= candidateTokens) {
      previouslyText = candidate;
      remaining -= candidateTokens;
    }
  }

  // Assemble final text
  const text = header + timelineText + summaryText + previouslyText;
  const tokens = countTokens(text);

  return { text, tokens, empty: false };
}
