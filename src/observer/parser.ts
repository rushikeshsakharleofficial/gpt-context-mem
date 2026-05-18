import { XMLParser } from 'fast-xml-parser';
import { createHash } from 'node:crypto';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ParsedObservation {
  type: string;
  title: string;
  subtitle: string | null;
  facts: string[];
  narrative: string | null;
  concepts: string[];
  files_read: string[];
  files_modified: string[];
  content_hash: string; // SHA-256 of normalized fields
}

export interface ParsedSummary {
  requested: string | null;
  investigated: string | null;
  learned: string | null;
  completed: string | null;
  next_steps: string | null;
  files_read: string[];
  files_modified: string[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const VALID_TYPES = ['code', 'debug', 'research', 'config', 'test', 'refactor', 'other'] as const;

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const ObservationSchema = z.object({
  type: z.enum(VALID_TYPES),
  title: z.string().min(1, 'title must be a non-empty string'),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function stripCodeFences(text: string): string {
  // Only strip when the entire payload is a single fenced block
  const match = text.match(/^\s*```(?:xml)?\s*\n([\s\S]*?)\n```\s*$/i);
  return match ? match[1] : text;
}

function splitCsv(value: unknown): string[] {
  if (typeof value !== 'string' || value.trim() === '') return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function toStringOrNull(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s.length > 0 ? s : null;
}

function toFactsArray(factsField: unknown): string[] {
  if (factsField === undefined || factsField === null) return [];

  // fast-xml-parser: single <fact> → string, multiple <fact> → string[]
  if (typeof factsField === 'object' && factsField !== null) {
    const obj = factsField as Record<string, unknown>;
    const fact = obj['fact'];
    if (Array.isArray(fact)) {
      return (fact as unknown[]).map(String).map((s) => s.trim()).filter((s) => s.length > 0);
    }
    if (fact !== undefined && fact !== null) {
      const s = String(fact).trim();
      return s.length > 0 ? [s] : [];
    }
  }

  return [];
}

// ---------------------------------------------------------------------------
// parseObservation
// ---------------------------------------------------------------------------

export function parseObservation(xml: string): ParsedObservation {
  const cleaned = stripCodeFences(xml);

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(cleaned) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`Invalid observation XML: parse error — ${String(err)}`);
  }

  const observation = parsed['observation'];
  if (!observation || typeof observation !== 'object') {
    throw new Error('Invalid observation XML: missing <observation> root element');
  }

  const obs = observation as Record<string, unknown>;

  const rawType = toStringOrNull(obs['@_type']) ?? '';
  const rawTitle = toStringOrNull(obs['@_title']) ?? '';
  const rawSubtitle = toStringOrNull(obs['@_subtitle']);

  // Zod validation
  const validation = ObservationSchema.safeParse({ type: rawType, title: rawTitle });
  if (!validation.success) {
    const issues = validation.error.issues.map((i) => i.message).join('; ');
    throw new Error(`Invalid observation XML: ${issues}`);
  }

  const facts = toFactsArray(obs['facts']);
  const narrative = toStringOrNull(obs['narrative']);
  const concepts = splitCsv(obs['concepts']);
  const files_read = splitCsv(obs['files_read']);
  const files_modified = splitCsv(obs['files_modified']);

  const { type, title } = validation.data;

  const content_hash = createHash('sha256')
    .update(JSON.stringify({ type, title, facts, concepts }))
    .digest('hex');

  return {
    type,
    title,
    subtitle: rawSubtitle,
    facts,
    narrative,
    concepts,
    files_read,
    files_modified,
    content_hash,
  };
}

// ---------------------------------------------------------------------------
// parseSummary
// ---------------------------------------------------------------------------

export function parseSummary(xml: string): ParsedSummary {
  const cleaned = stripCodeFences(xml);

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(cleaned) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`Invalid summary XML: parse error — ${String(err)}`);
  }

  const summary = parsed['summary'];
  if (!summary || typeof summary !== 'object') {
    throw new Error('Invalid summary XML: missing <summary> root element');
  }

  const s = summary as Record<string, unknown>;

  return {
    requested: toStringOrNull(s['requested']),
    investigated: toStringOrNull(s['investigated']),
    learned: toStringOrNull(s['learned']),
    completed: toStringOrNull(s['completed']),
    next_steps: toStringOrNull(s['next_steps']),
    files_read: splitCsv(s['files_read']),
    files_modified: splitCsv(s['files_modified']),
  };
}
