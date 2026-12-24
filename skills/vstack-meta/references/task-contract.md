# Tasks and attempts

Task keys are `<PREFIX>-001`, attempt keys `<PREFIX>-001-A1`. `vstack help <command>` explains every flag; `--json` prints full records, so prefer the text.

## Store

Reuse the project's authorized tracker if any, keeping only missing execution references locally. Otherwise `vstack` is the store. Only the coordinator writes tasks and attempts, only through `vstack`; never touch the database or `.nf/tasks.json`, nor restore a backup while a `vstack` command runs. Workers write only their own attempt: reports, attachments, commits, branch and worktree.

Without `vstack` on PATH, keep `{"schema_version": 2, "coordinator": {}, "tasks": []}` in `.nf/tasks.json` of the durable primary checkout, not a worktree: tasks and attempts with the fields below, ISO 8601 UTC times and valid UTF-8; preserve unrelated records and re-read to validate. Workers then report only in their final message. Keep `.vstack/` untracked: if `git ls-files -- .vstack` lists files, stop and ask; else ensure `/.vstack/` is in the Git directory's `info/exclude`, never in the shared `.gitignore`. `vstack import` loads the file once `vstack` is available.

Record only real host IDs; unknown values stay `null`. Never store tokens, credentials, transcripts, tool logs or quota guesses.

## Task

`title`, `goal`, `acceptance` (observable checks), `profile`, `strategy`, `--ui`, `--kind design`, `--authorization` (allowed work and exclusions), dependencies.

- `--depends-on` (`needs`) blocks attempts until that task is done or integrated on the attempt's `--branch`; `--parent` never blocks. `vstack task depend <KEY> --on <OTHER> --kind needs|parent` changes an edge.
- A `todo` task is ready when its `needs` are done, its decisions resolved and no attempt owns it: `vstack status` lists them.

Transitions:

- `proposed` → `todo`: `vstack task approve`, on the user's approval or in autonomous mode.
- `todo` or `review` → `working`: a writing attempt starts.
- `working` → `review`: `vstack task deliver`, with every item checked; or `blocked` with a concrete condition.
- `review` → `done`: `vstack task accept`. A parent goes there straight from `todo` or `working`.
- `review` → `working`: `vstack task reject --comment` records the user's rejection.
- `blocked` → `todo` once resolved.
- Anything unfinished → `cancelled`, after stopping its work. Reopen `done` or `cancelled` only on explicit request.

## Attempt

At most one live writing attempt (`implementation`, `integration`) per task. Record it before dispatch.

- `vstack task deliver` ends an implementation; `vstack attempt finish` ends every other kind and every failure.
- The worker's report records worktree, branch and commits. If its `note:` or the review decision says a commit, base or head is missing, fix it with `vstack attempt update <ATTEMPT> --add-commit <sha>` or `vstack review decide <KEY> --base <sha> --head <sha>`.
- Evidence a command verifies starts with `cmd: <command>`; the review gate counts it. Record what you verified yourself with `vstack task check <KEY> --item <n> --result pass|fail --evidence "..."`.
- An integration needs a review accepted on the current head or a skip decision; a later commit or attempt voids either: rerun `vstack review decide <KEY>`.
- Match late results to their attempt; a superseded result never closes or reopens work.

## Results

Workers end with the `vstack-worker` block. Read `RESULT`, `CHECKS`, `REMAINING` and `RISKS`; a `BLOCKED` one adds `BLOCKER`, `TRIED`, `LAST_VERIFIED`, `CHECKPOINT` and `NEEDS`.

A discussion ends with one `t3_thread_send` to the coordinator; put this format in its brief:

```text
VSTACK-RESULT <topic>
decision: <one line>
tasks:
  - title: <title>
    goal: <observable outcome>
    acceptance: [<verifiable check>, ...]
    depends_on: [<task id or title>]
    profile: bounded | reasoning | lookup
END
```
