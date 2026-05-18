export interface RawToolRecord {
  tool_name: string;
  tool_input: unknown;
  tool_response: unknown;
  cwd: string;
  session_id: string;
}

export interface SessionContext {
  session_id: string;
  cwd: string;
  last_assistant_message: string;
  user_prompts: string[];
  observation_titles: string[]; // titles of observations already recorded this session
}

export const VALID_TYPES = ['code', 'debug', 'research', 'config', 'test', 'refactor', 'other'] as const;

export function buildObservationPrompt(batch: RawToolRecord[]): string {
  const batchJson = JSON.stringify(batch, null, 2);

  return `You are a coding session observer. Analyze the following batch of tool calls from an OpenAI Codex CLI coding agent session and emit a single structured XML observation describing what happened.

Rules:
- Emit ONLY the XML observation element. No preamble, no explanation, no markdown fences.
- The root element must be <observation> with attributes: type, title, subtitle (optional).
- type must be one of: ${VALID_TYPES.join(', ')}
- title must be ≤ 80 characters, present-tense, factual (e.g. "Implemented auth middleware in express")
- subtitle must be ≤ 120 characters, optional context
- facts: 2–5 <fact> elements inside <facts>
- narrative: ≤ 200 characters of prose description inside <narrative>
- concepts: 3–8 comma-separated keywords inside <concepts>
- files_read: comma-separated relative paths inside <files_read> (empty if none)
- files_modified: comma-separated relative paths inside <files_modified> (empty if none)

Output schema (emit ONLY this XML, nothing else):
<observation type="TYPE" title="TITLE" subtitle="SUBTITLE">
  <facts>
    <fact>First key fact</fact>
    <fact>Second key fact</fact>
  </facts>
  <narrative>Brief prose description of what happened</narrative>
  <concepts>comma,separated,keywords</concepts>
  <files_read>path/to/file.ts,other/file.ts</files_read>
  <files_modified>path/to/file.ts</files_modified>
</observation>

Tool batch to analyze:
${batchJson}`;
}

export function buildSummaryPrompt(session: SessionContext): string {
  const userPromptsText = session.user_prompts.length > 0
    ? session.user_prompts.map((p, i) => `  [${i + 1}] ${p}`).join('\n')
    : '  (none)';

  const observationTitlesText = session.observation_titles.length > 0
    ? session.observation_titles.map((t, i) => `  [${i + 1}] ${t}`).join('\n')
    : '  (none)';

  return `You are a coding session observer. Analyze the session context below and emit a structured XML summary of what was accomplished.

Rules:
- Emit ONLY the XML summary element. No preamble, no explanation, no markdown fences.
- All fields are optional but should be filled when information is available.
- All field values must be ≤ 300 characters.
- files_read and files_modified are comma-separated relative paths (empty if none).

Output schema (emit ONLY this XML, nothing else):
<summary>
  <requested>What the user asked for</requested>
  <investigated>Files and systems examined</investigated>
  <learned>Key technical insights</learned>
  <completed>What was accomplished</completed>
  <next_steps>Suggested follow-up work</next_steps>
  <files_read>comma,separated,paths</files_read>
  <files_modified>comma,separated,paths</files_modified>
</summary>

Session context:
- Session ID: ${session.session_id}
- Working directory: ${session.cwd}

User prompts in this session:
${userPromptsText}

Observations recorded this session:
${observationTitlesText}

Last assistant message:
${session.last_assistant_message || '(none)'}`;
}
