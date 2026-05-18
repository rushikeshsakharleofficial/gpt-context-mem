// ---------------------------------------------------------------------------
// purge command — delete all memory for a project
// ---------------------------------------------------------------------------

import { confirm, isCancel, cancel } from '@clack/prompts';
import { getDb, closeDb } from '../../storage/db.js';

function parseArgs(args: string[]): { project?: string } {
  let project: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--project' && i + 1 < args.length) {
      project = args[++i];
    }
  }

  return { project };
}

export async function run(args: string[]): Promise<void> {
  const { project } = parseArgs(args);

  if (!project) {
    console.error('Usage: gpt-context-mem purge --project <cwd>');
    process.exit(1);
  }

  const confirmed = await confirm({
    message: `Delete all memory for ${project}? This cannot be undone.`,
  });

  if (isCancel(confirmed) || !confirmed) {
    cancel('Purge cancelled.');
    return;
  }

  const db = getDb();

  // Count observations before deletion for reporting
  const countRow = db
    .prepare('SELECT COUNT(*) as n FROM observations WHERE cwd = ?')
    .get(project) as { n: number };
  const observationCount = countRow.n;

  const deleteAll = getDb().transaction(() => {
    db.prepare('DELETE FROM observations WHERE cwd = ?').run(project);

    // Also clean up FTS index (content table — delete orphaned entries)
    try {
      db.prepare(
        `DELETE FROM observations_fts WHERE rowid NOT IN (SELECT id FROM observations)`
      ).run();
    } catch {
      // ignore FTS cleanup errors
    }

    db.prepare('DELETE FROM sdk_sessions WHERE cwd = ?').run(project);
    db.prepare('DELETE FROM session_summaries WHERE cwd = ?').run(project);
    db.prepare('DELETE FROM user_prompts WHERE cwd = ?').run(project);
    db.prepare('DELETE FROM pending_messages WHERE cwd = ?').run(project);
    db.prepare('DELETE FROM projects WHERE cwd = ?').run(project);
  });
  deleteAll();

  closeDb();

  console.log(`Deleted ${observationCount} observation(s) for ${project}.`);
}
