import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface NormalizedHookInput {
  session_id: string;
  cwd: string;
  event: 'session-start' | 'user-prompt' | 'post-tool' | 'stop';
  model: string | null;
  transcript_path: string | null;
  tool_name: string | null;
  tool_input: unknown | null;
  tool_response: unknown | null;
  prompt: string | null;
  turn_id: string | null;
}

export interface CodexHookOutput {
  continue: boolean;
  systemMessage?: string;
  stopReason?: string;
  suppressOutput?: boolean;
}

export interface HandlerOutput {
  continue: boolean;
  systemMessage?: string;
  suppressOutput?: boolean;
}

// ---------------------------------------------------------------------------
// Event name mapping
// ---------------------------------------------------------------------------

const EVENT_MAP: Record<string, NormalizedHookInput['event']> = {
  SessionStart: 'session-start',
  UserPromptSubmit: 'user-prompt',
  PostToolUse: 'post-tool',
  Stop: 'stop',
};

// ---------------------------------------------------------------------------
// normalizeInput
// ---------------------------------------------------------------------------

export function normalizeInput(
  raw: unknown,
  event: NormalizedHookInput['event'],
): NormalizedHookInput {
  // If raw is a string, parse it as JSON
  let obj: Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      obj = {};
    }
  } else if (raw !== null && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  } else {
    obj = {};
  }

  // Map hook_event_name to internal event, fall back to passed event argument
  const hookEventName = obj['hook_event_name'];
  const mappedEvent =
    typeof hookEventName === 'string' && hookEventName in EVENT_MAP
      ? EVENT_MAP[hookEventName]
      : event;

  // session_id: use provided value or generate a UUID fallback
  const rawSessionId = obj['session_id'];
  const session_id =
    typeof rawSessionId === 'string' && rawSessionId.length > 0
      ? rawSessionId
      : generateUuid();

  // cwd: use provided value or fall back to process.cwd()
  const rawCwd = obj['cwd'];
  const cwd =
    typeof rawCwd === 'string' && rawCwd.length > 0 ? rawCwd : process.cwd();

  // Optional string fields
  const model = typeof obj['model'] === 'string' ? obj['model'] : null;
  const transcript_path =
    typeof obj['transcript_path'] === 'string' ? obj['transcript_path'] : null;
  const tool_name =
    typeof obj['tool_name'] === 'string' ? obj['tool_name'] : null;
  const prompt = typeof obj['prompt'] === 'string' ? obj['prompt'] : null;
  const turn_id = typeof obj['turn_id'] === 'string' ? obj['turn_id'] : null;

  // tool_input / tool_response: any value (including null) is valid
  const tool_input =
    'tool_input' in obj ? (obj['tool_input'] ?? null) : null;
  const tool_response =
    'tool_response' in obj ? (obj['tool_response'] ?? null) : null;

  return {
    session_id,
    cwd,
    event: mappedEvent,
    model,
    transcript_path,
    tool_name,
    tool_input,
    tool_response,
    prompt,
    turn_id,
  };
}

// ---------------------------------------------------------------------------
// formatOutput
// ---------------------------------------------------------------------------

export function formatOutput(
  output: Partial<CodexHookOutput> & { continue: boolean },
): CodexHookOutput {
  const result: CodexHookOutput = { continue: output.continue };

  if (output.systemMessage !== undefined) {
    result.systemMessage = output.systemMessage;
  }
  if (output.stopReason !== undefined) {
    result.stopReason = output.stopReason;
  }
  if (output.suppressOutput !== undefined) {
    result.suppressOutput = output.suppressOutput;
  }

  return result;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateUuid(): string {
  // Use the built-in crypto.randomUUID() if available (Node 14.17+, 21+ guaranteed)
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for older Node versions
  return crypto.randomBytes(16).toString('hex');
}
