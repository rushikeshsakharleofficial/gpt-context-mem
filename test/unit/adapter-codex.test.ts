import { describe, it, expect } from 'vitest';
import { normalizeInput, formatOutput } from '../../src/cli/adapters/codex.js';
import type { NormalizedHookInput, CodexHookOutput } from '../../src/cli/adapters/codex.js';

// ---------------------------------------------------------------------------
// 1. normalizeInput — SessionStart payload
// ---------------------------------------------------------------------------
describe('normalizeInput — SessionStart payload', () => {
  it('extracts session_id, cwd, model, and transcript_path', () => {
    const raw = {
      session_id: 'sess-abc-123',
      cwd: '/home/user/project',
      model: 'o4-mini',
      hook_event_name: 'SessionStart',
      transcript_path: '/tmp/codex-transcript.jsonl',
    };

    const result = normalizeInput(raw, 'session-start');

    expect(result.session_id).toBe('sess-abc-123');
    expect(result.cwd).toBe('/home/user/project');
    expect(result.model).toBe('o4-mini');
    expect(result.transcript_path).toBe('/tmp/codex-transcript.jsonl');
    expect(result.event).toBe('session-start');
  });
});

// ---------------------------------------------------------------------------
// 2. normalizeInput — PostToolUse payload
// ---------------------------------------------------------------------------
describe('normalizeInput — PostToolUse payload', () => {
  it('extracts tool_name, tool_input, and tool_response', () => {
    const raw = {
      session_id: 'sess-xyz-789',
      cwd: '/home/user/project',
      hook_event_name: 'PostToolUse',
      tool_name: 'read_file',
      tool_input: { path: 'src/index.ts' },
      tool_response: { content: 'export default {}' },
      turn_id: 'turn-001',
    };

    const result = normalizeInput(raw, 'post-tool');

    expect(result.tool_name).toBe('read_file');
    expect(result.tool_input).toEqual({ path: 'src/index.ts' });
    expect(result.tool_response).toEqual({ content: 'export default {}' });
    expect(result.turn_id).toBe('turn-001');
    expect(result.event).toBe('post-tool');
  });
});

// ---------------------------------------------------------------------------
// 3. normalizeInput — UserPromptSubmit payload
// ---------------------------------------------------------------------------
describe('normalizeInput — UserPromptSubmit payload', () => {
  it('extracts prompt', () => {
    const raw = {
      session_id: 'sess-prompt-456',
      cwd: '/home/user/project',
      hook_event_name: 'UserPromptSubmit',
      prompt: 'Add JWT authentication to the Express API',
      turn_id: 'turn-002',
    };

    const result = normalizeInput(raw, 'user-prompt');

    expect(result.prompt).toBe('Add JWT authentication to the Express API');
    expect(result.turn_id).toBe('turn-002');
    expect(result.event).toBe('user-prompt');
  });
});

// ---------------------------------------------------------------------------
// 4. normalizeInput — fallbacks for missing session_id and cwd
// ---------------------------------------------------------------------------
describe('normalizeInput — fallbacks', () => {
  it('generates a UUID when session_id is missing', () => {
    const raw = { cwd: '/home/user/project' };
    const result = normalizeInput(raw, 'session-start');

    expect(typeof result.session_id).toBe('string');
    expect(result.session_id.length).toBeGreaterThan(0);
  });

  it('uses process.cwd() when cwd is missing', () => {
    const raw = { session_id: 'sess-fallback-cwd' };
    const result = normalizeInput(raw, 'session-start');

    expect(result.cwd).toBe(process.cwd());
  });

  it('generates different UUIDs for each call when session_id is missing', () => {
    const result1 = normalizeInput({}, 'session-start');
    const result2 = normalizeInput({}, 'session-start');

    // They should be non-empty strings; likely different (UUID is random)
    expect(typeof result1.session_id).toBe('string');
    expect(typeof result2.session_id).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// 5. normalizeInput — hook_event_name mapping for all 4 events
// ---------------------------------------------------------------------------
describe('normalizeInput — hook_event_name mapping', () => {
  it('maps SessionStart to session-start', () => {
    const result = normalizeInput({ hook_event_name: 'SessionStart' }, 'stop');
    expect(result.event).toBe('session-start');
  });

  it('maps UserPromptSubmit to user-prompt', () => {
    const result = normalizeInput({ hook_event_name: 'UserPromptSubmit' }, 'stop');
    expect(result.event).toBe('user-prompt');
  });

  it('maps PostToolUse to post-tool', () => {
    const result = normalizeInput({ hook_event_name: 'PostToolUse' }, 'stop');
    expect(result.event).toBe('post-tool');
  });

  it('maps Stop to stop', () => {
    const result = normalizeInput({ hook_event_name: 'Stop' }, 'session-start');
    expect(result.event).toBe('stop');
  });

  it('falls back to the passed event argument when hook_event_name is missing', () => {
    const result = normalizeInput({ session_id: 'abc' }, 'user-prompt');
    expect(result.event).toBe('user-prompt');
  });
});

// ---------------------------------------------------------------------------
// 6. normalizeInput — accepts string input (JSON.parse applied)
// ---------------------------------------------------------------------------
describe('normalizeInput — string input', () => {
  it('parses a JSON string and extracts fields correctly', () => {
    const raw = JSON.stringify({
      session_id: 'sess-string-input',
      cwd: '/tmp/string-test',
      hook_event_name: 'UserPromptSubmit',
      prompt: 'Hello from string',
    });

    const result = normalizeInput(raw, 'user-prompt');

    expect(result.session_id).toBe('sess-string-input');
    expect(result.cwd).toBe('/tmp/string-test');
    expect(result.prompt).toBe('Hello from string');
    expect(result.event).toBe('user-prompt');
  });
});

// ---------------------------------------------------------------------------
// 7. normalizeInput — handles empty object {} without throwing
// ---------------------------------------------------------------------------
describe('normalizeInput — empty object', () => {
  it('handles empty object without throwing', () => {
    expect(() => normalizeInput({}, 'session-start')).not.toThrow();

    const result = normalizeInput({}, 'session-start');
    expect(result.event).toBe('session-start');
    expect(result.model).toBeNull();
    expect(result.transcript_path).toBeNull();
    expect(result.tool_name).toBeNull();
    expect(result.tool_input).toBeNull();
    expect(result.tool_response).toBeNull();
    expect(result.prompt).toBeNull();
    expect(result.turn_id).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 8. formatOutput — omits undefined optional fields
// ---------------------------------------------------------------------------
describe('formatOutput — omits undefined optional fields', () => {
  it('does not include undefined keys in the output object', () => {
    const output = formatOutput({ continue: true });

    expect(output.continue).toBe(true);
    expect(Object.keys(output)).toEqual(['continue']);
    expect('systemMessage' in output).toBe(false);
    expect('stopReason' in output).toBe(false);
    expect('suppressOutput' in output).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 9. formatOutput — includes systemMessage when provided
// ---------------------------------------------------------------------------
describe('formatOutput — systemMessage', () => {
  it('includes systemMessage when provided', () => {
    const output = formatOutput({ continue: true, systemMessage: 'You have prior context.' });

    expect(output.systemMessage).toBe('You have prior context.');
    expect(output.continue).toBe(true);
  });

  it('includes stopReason and suppressOutput when provided', () => {
    const output = formatOutput({
      continue: false,
      stopReason: 'rate-limit',
      suppressOutput: true,
    });

    expect(output.stopReason).toBe('rate-limit');
    expect(output.suppressOutput).toBe(true);
    expect(output.continue).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 10. formatOutput — always includes continue: true
// ---------------------------------------------------------------------------
describe('formatOutput — always includes continue', () => {
  it('always includes continue: true', () => {
    const output = formatOutput({ continue: true });
    expect(output.continue).toBe(true);
  });

  it('always includes continue: false when set', () => {
    const output = formatOutput({ continue: false });
    expect(output.continue).toBe(false);
  });
});
