#!/usr/bin/env node
// ---------------------------------------------------------------------------
// gpt-context-mem CLI dispatcher
// ---------------------------------------------------------------------------

const arg = process.argv[2];

async function main(): Promise<void> {
  switch (arg) {
    case undefined:
    case 'install': {
      const { run } = await import('./commands/install.js');
      await run();
      break;
    }

    case 'uninstall':
    case 'remove': {
      const { run } = await import('./commands/uninstall.js');
      await run();
      break;
    }

    case 'worker': {
      const sub = process.argv[3];
      if (sub === 'start') {
        // Actually start the worker daemon (blocking)
        const { startWorker } = await import('../worker/server.js');
        await startWorker();
      } else {
        const { run } = await import('./commands/worker.js');
        await run(sub ?? '');
      }
      break;
    }

    case 'hook': {
      const event = process.argv[3] as 'session-start' | 'user-prompt' | 'post-tool' | 'stop';
      const { runHook } = await import('./hook.js');
      await runHook(event);
      break;
    }

    case 'search': {
      const args = process.argv.slice(3);
      const { run } = await import('./commands/search.js');
      await run(args);
      break;
    }

    case 'timeline': {
      const args = process.argv.slice(3);
      const { run } = await import('./commands/timeline.js');
      await run(args);
      break;
    }

    case 'purge': {
      const args = process.argv.slice(3);
      const { run } = await import('./commands/purge.js');
      await run(args);
      break;
    }

    case 'doctor': {
      const { run } = await import('./commands/doctor.js');
      await run();
      break;
    }

    case '--version':
    case '-v':
      console.log('gpt-context-mem 0.1.0');
      break;

    case '--help':
    case '-h':
      printHelp();
      break;

    default:
      console.error(`Unknown command: ${arg}\nRun 'gpt-context-mem --help'`);
      process.exit(1);
  }
}

function printHelp(): void {
  console.log(`gpt-context-mem — persistent memory for OpenAI Codex CLI

Usage:
  gpt-context-mem [command]

Commands:
  install              Interactive install — write hooks, patch config.toml, start worker
  uninstall / remove   Remove hooks, clean config.toml, stop worker
  worker <sub>         Manage the background worker daemon
    start              Start the worker daemon
    stop               Stop the worker daemon
    restart            Restart the worker daemon
    status             Show worker status
  search <query>       Search memory for matching observations
  timeline             Show observation timeline for a project
  purge                Delete all memory for a project
  doctor               Show diagnostic report

Flags:
  --version, -v        Print version
  --help, -h           Print this help
`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
