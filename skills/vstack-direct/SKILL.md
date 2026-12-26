---
name: vstack-direct
description: Do the current task in this chat while VeinStack records it. Use when the user wants this chat itself to do the work and keep it on the board, with no coordinator.
argument-hint: "[what you want done]"
---

# VeinStack Direct

You do the work here; these commands only record it.

1. The task the user names, or a new one, with their words copied:
   `vstack task add --title "…" --goal "<what they will see>" --acceptance "<a check>" --said "<their words>"`
2. `vstack attempt start <TASK> --kind implementation --mechanism direct --strategy direct --provider <yours> --model <yours> --base-commit <HEAD>`
   `vstack attempt update <ATTEMPT> --status active --thread-id "$T3CODE_THREAD_ID"` (in PowerShell, `$env:T3CODE_THREAD_ID`)
3. `vstack brief <ATTEMPT>` says how it is reported, also in a project with a database or with screens. Do the work, commit it and report it as it says.
4. `vstack task deliver <TASK> --pass all --accept`, and follow its `next:` lines. Without `--accept` while something has to be merged.
5. `vstack task accept <TASK>` once every point passes and it is merged, if it had to be. `--approved-by-user` only after the user says so in their own words.
