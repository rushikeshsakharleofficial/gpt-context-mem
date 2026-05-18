import { describe, it, expect } from 'vitest';
import { parseObservation, parseSummary } from '../../src/observer/parser.js';
import { buildObservationPrompt, buildSummaryPrompt } from '../../src/observer/prompts.js';
import type { RawToolRecord, SessionContext } from '../../src/observer/prompts.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeObservationXml(overrides: {
  type?: string;
  title?: string;
  subtitle?: string;
  facts?: string[];
  narrative?: string;
  concepts?: string;
  files_read?: string;
  files_modified?: string;
} = {}): string {
  const type = overrides.type ?? 'code';
  const title = overrides.title ?? 'Implemented auth middleware in express';
  const subtitle = overrides.subtitle ?? 'express middleware layer';
  const facts = overrides.facts ?? [
    'Created middleware file at src/middleware/auth.ts',
    'Added JWT validation logic',
    'Registered middleware in app.ts',
  ];
  const narrative = overrides.narrative ?? 'Agent implemented JWT authentication middleware for Express.';
  const concepts = overrides.concepts ?? 'authentication,jwt,express,middleware';
  const files_read = overrides.files_read ?? 'src/app.ts,src/routes/index.ts';
  const files_modified = overrides.files_modified ?? 'src/middleware/auth.ts,src/app.ts';

  const factElements = facts.map((f) => `    <fact>${f}</fact>`).join('\n');

  return `<observation type="${type}" title="${title}" subtitle="${subtitle}">
  <facts>
${factElements}
  </facts>
  <narrative>${narrative}</narrative>
  <concepts>${concepts}</concepts>
  <files_read>${files_read}</files_read>
  <files_modified>${files_modified}</files_modified>
</observation>`;
}

function makeSummaryXml(overrides: {
  requested?: string;
  investigated?: string;
  learned?: string;
  completed?: string;
  next_steps?: string;
  files_read?: string;
  files_modified?: string;
} = {}): string {
  const requested = overrides.requested ?? 'Add JWT auth to the Express API';
  const investigated = overrides.investigated ?? 'src/app.ts, src/routes/index.ts';
  const learned = overrides.learned ?? 'App uses express-validator for input checks';
  const completed = overrides.completed ?? 'Implemented JWT middleware and registered it globally';
  const next_steps = overrides.next_steps ?? 'Add refresh token endpoint';
  const files_read = overrides.files_read ?? 'src/app.ts,src/routes/index.ts';
  const files_modified = overrides.files_modified ?? 'src/middleware/auth.ts,src/app.ts';

  return `<summary>
  <requested>${requested}</requested>
  <investigated>${investigated}</investigated>
  <learned>${learned}</learned>
  <completed>${completed}</completed>
  <next_steps>${next_steps}</next_steps>
  <files_read>${files_read}</files_read>
  <files_modified>${files_modified}</files_modified>
</summary>`;
}

// ---------------------------------------------------------------------------
// 1. parseObservation — parses valid XML with all fields
// ---------------------------------------------------------------------------
describe('parseObservation', () => {
  it('parses valid XML with all fields', () => {
    const xml = makeObservationXml();
    const result = parseObservation(xml);

    expect(result.type).toBe('code');
    expect(result.title).toBe('Implemented auth middleware in express');
    expect(result.subtitle).toBe('express middleware layer');
    expect(result.facts).toHaveLength(3);
    expect(result.facts[0]).toBe('Created middleware file at src/middleware/auth.ts');
    expect(result.narrative).toBe('Agent implemented JWT authentication middleware for Express.');
    expect(result.concepts).toEqual(['authentication', 'jwt', 'express', 'middleware']);
    expect(result.files_read).toEqual(['src/app.ts', 'src/routes/index.ts']);
    expect(result.files_modified).toEqual(['src/middleware/auth.ts', 'src/app.ts']);
    expect(typeof result.content_hash).toBe('string');
    expect(result.content_hash).toHaveLength(64); // SHA-256 hex
  });

  // -------------------------------------------------------------------------
  // 2. Handles single <fact> (not array) correctly
  // -------------------------------------------------------------------------
  it('handles single <fact> element (not array)', () => {
    const xml = makeObservationXml({ facts: ['Only one fact here'] });
    const result = parseObservation(xml);

    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]).toBe('Only one fact here');
  });

  // -------------------------------------------------------------------------
  // 3. Strips markdown fences before parsing
  // -------------------------------------------------------------------------
  it('strips markdown fences before parsing', () => {
    const innerXml = makeObservationXml();
    const fenced = `\`\`\`xml\n${innerXml}\n\`\`\``;
    const result = parseObservation(fenced);

    expect(result.type).toBe('code');
    expect(result.title).toBe('Implemented auth middleware in express');
  });

  // -------------------------------------------------------------------------
  // 4. Splits comma-separated fields into arrays
  // -------------------------------------------------------------------------
  it('splits comma-separated concepts, files_read, files_modified into arrays', () => {
    const xml = makeObservationXml({
      concepts: 'typescript, react, hooks, state',
      files_read: 'src/App.tsx, src/hooks/useAuth.ts',
      files_modified: 'src/components/Login.tsx',
    });
    const result = parseObservation(xml);

    expect(result.concepts).toEqual(['typescript', 'react', 'hooks', 'state']);
    expect(result.files_read).toEqual(['src/App.tsx', 'src/hooks/useAuth.ts']);
    expect(result.files_modified).toEqual(['src/components/Login.tsx']);
  });

  // -------------------------------------------------------------------------
  // 5. Computes deterministic content_hash
  // -------------------------------------------------------------------------
  it('computes deterministic content_hash (same input = same hash)', () => {
    const xml = makeObservationXml();
    const result1 = parseObservation(xml);
    const result2 = parseObservation(xml);

    expect(result1.content_hash).toBe(result2.content_hash);
  });

  // -------------------------------------------------------------------------
  // 6. Throws on invalid XML (missing <observation> root)
  // -------------------------------------------------------------------------
  it('throws on invalid XML missing <observation> root', () => {
    const badXml = '<notobservation type="code" title="test"><facts></facts></notobservation>';
    expect(() => parseObservation(badXml)).toThrow(/Invalid observation XML/);
  });

  // -------------------------------------------------------------------------
  // 7. Throws on missing title attribute
  // -------------------------------------------------------------------------
  it('throws on missing title attribute', () => {
    const xml = `<observation type="code">
  <facts><fact>Some fact</fact></facts>
  <narrative>Something happened</narrative>
  <concepts>concept1,concept2,concept3</concepts>
  <files_read></files_read>
  <files_modified></files_modified>
</observation>`;
    expect(() => parseObservation(xml)).toThrow(/Invalid observation XML/);
  });
});

// ---------------------------------------------------------------------------
// 8. parseSummary — parses valid summary XML with all fields
// ---------------------------------------------------------------------------
describe('parseSummary', () => {
  it('parses valid summary XML with all fields', () => {
    const xml = makeSummaryXml();
    const result = parseSummary(xml);

    expect(result.requested).toBe('Add JWT auth to the Express API');
    expect(result.investigated).toBe('src/app.ts, src/routes/index.ts');
    expect(result.learned).toBe('App uses express-validator for input checks');
    expect(result.completed).toBe('Implemented JWT middleware and registered it globally');
    expect(result.next_steps).toBe('Add refresh token endpoint');
    expect(result.files_read).toEqual(['src/app.ts', 'src/routes/index.ts']);
    expect(result.files_modified).toEqual(['src/middleware/auth.ts', 'src/app.ts']);
  });

  // -------------------------------------------------------------------------
  // 9. Returns nulls for missing optional fields
  // -------------------------------------------------------------------------
  it('returns nulls for missing optional fields', () => {
    const xml = `<summary>
  <requested>Just the request</requested>
</summary>`;
    const result = parseSummary(xml);

    expect(result.requested).toBe('Just the request');
    expect(result.investigated).toBeNull();
    expect(result.learned).toBeNull();
    expect(result.completed).toBeNull();
    expect(result.next_steps).toBeNull();
    expect(result.files_read).toEqual([]);
    expect(result.files_modified).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 10. buildObservationPrompt — returns non-empty string with tool batch JSON
// ---------------------------------------------------------------------------
describe('buildObservationPrompt', () => {
  it('returns a non-empty string containing the tool batch JSON', () => {
    const batch: RawToolRecord[] = [
      {
        tool_name: 'read_file',
        tool_input: { path: 'src/index.ts' },
        tool_response: { content: 'export default {}' },
        cwd: '/home/user/project',
        session_id: 'session-abc-123',
      },
    ];

    const prompt = buildObservationPrompt(batch);

    expect(typeof prompt).toBe('string');
    expect(prompt.length).toBeGreaterThan(0);
    expect(prompt).toContain('read_file');
    expect(prompt).toContain('session-abc-123');
    expect(prompt).toContain(JSON.stringify(batch, null, 2));
  });
});

// ---------------------------------------------------------------------------
// 11. buildSummaryPrompt — returns non-empty string mentioning "summary"
// ---------------------------------------------------------------------------
describe('buildSummaryPrompt', () => {
  it('returns a non-empty string mentioning "summary"', () => {
    const session: SessionContext = {
      session_id: 'session-xyz-789',
      cwd: '/home/user/project',
      last_assistant_message: 'I have completed the task.',
      user_prompts: ['Add JWT auth', 'Also add refresh tokens'],
      observation_titles: ['Implemented auth middleware', 'Added refresh token endpoint'],
    };

    const prompt = buildSummaryPrompt(session);

    expect(typeof prompt).toBe('string');
    expect(prompt.length).toBeGreaterThan(0);
    expect(prompt.toLowerCase()).toContain('summary');
    expect(prompt).toContain('session-xyz-789');
  });
});
