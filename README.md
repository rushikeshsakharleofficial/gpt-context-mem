# gpt-context-mem

Persistent memory for OpenAI Codex CLI

Hooks into Codex's lifecycle to compress tool activity into structured observations and replay them as context on every new session.

## Prerequisites

- Node.js >= 20
- OpenAI Codex CLI: `npm i -g @openai/codex`
- `OPENAI_API_KEY` set in your environment

## Install

```bash
npx gpt-context-mem install
```

Writes 4 hook scripts to `~/.codex/hooks/gpt-context-mem/`, patches `~/.codex/config.toml` to register them, initializes a SQLite database at `~/.gpt-context-mem/gpt-context-mem.db`, and starts the background worker daemon.

## Usage

Run `codex` normally — memory is automatic.

## Commands

| Command | Description |
|---|---|
| `gpt-context-mem install` | Install and configure hooks |
| `gpt-context-mem uninstall` | Remove hooks (preserves data) |
| `gpt-context-mem worker start\|stop\|restart\|status` | Daemon control |
| `gpt-context-mem search <query>` | Search past observations |
| `gpt-context-mem timeline [--days N]` | Show recent activity |
| `gpt-context-mem purge --project <path>` | Delete project memory |
| `gpt-context-mem doctor` | Diagnose the installation |

## How it works

1. Codex fires `SessionStart` → hook fetches prior context timeline → injected as a system message before the conversation begins.
2. Every tool call fires `PostToolUse` → observation queued → background worker calls OpenAI to compress it into structured XML → stored in SQLite FTS5 DB.
3. `Stop` hook fires → session summary generated and stored.
4. Next session sees a timeline of recent observations plus the latest session summary.

## Data storage

| Path | Purpose |
|---|---|
| `~/.gpt-context-mem/gpt-context-mem.db` | SQLite FTS5 database |
| `~/.gpt-context-mem/logs/` | Worker and hook logs |
| `~/.gpt-context-mem/settings.json` | Configuration |

## Configuration

`~/.gpt-context-mem/settings.json` defaults:

```json
{
  "observer":    { "model": "gpt-4o-mini", "max_tokens": 2048 },
  "context":     { "max_tokens_inject": 4000 },
  "worker":      { "port": 37788 },
  "compaction":  { "threshold_pct": 80 }
}
```

## Uninstall

```bash
gpt-context-mem uninstall
# Data preserved at ~/.gpt-context-mem/
# To delete data: rm -rf ~/.gpt-context-mem/
```
