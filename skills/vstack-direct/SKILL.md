---
name: vstack-direct
description: Implement the current task in this T3 thread while VeinStack records the task and attempt. Use when the user wants the thread itself to do the work, with no vstack-meta coordinator.
---

# VeinStack Direct

## Start

1. Reuse the task the user names, or create one (repeat `--acceptance`):
   `vstack task add --title "..." --goal "..." --acceptance "..."`
2. Record the attempt with this thread's own provider and model:
   `vstack attempt start <task> --kind implementation --mechanism direct --strategy direct --provider <provider> --model <model> --base-commit <HEAD>`
3. Attach this thread, the `parentThreadId` of `orchestrator_capabilities`:
   `vstack attempt update <attempt> --status active --thread-id <parentThreadId>`

Implement here. Never register subagents; `vstack sync` finds them.

## Finish

1. Verify every acceptance item and commit. A `ui` task needs one screenshot per project theme of
   every changed screen and state (`vstack attempt attach`).
2. Report from the checkout that holds the work, a summary on stdin and one `--check` per passing
   item. It records the commits; act on any `note:`.
   `vstack attempt report <attempt> --kind result --check "1=cmd: <command>" --check "2=<evidence>"`
   In a project with a database always add `--migrations "<names>"` with the migrations of the
   branch, or `--migrations none`, and never run them against the database other worktrees use.
3. `vstack task deliver <task> --pass all` finishes the attempt. Follow its `next:` lines.
   A repair: `--check` every item again. A review: a separate attempt, run by a different
   thread with the vstack-review skill and finished with its `--verdict`, or ask the user.
4. `vstack task accept <task>` once every item passes and the change is merged. Pass
   `--approved-by-user` only after the user approves in their own words, in chat or on the board;
   never infer it. VeinStack asks for it on every design task and `large` or unsized UI change.
