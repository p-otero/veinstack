---
name: vstack-review
description: Review work that another agent did, against what was asked for. Use when your assignment names a review attempt such as APP-001-A2, or the user asks this chat for an independent review of a VeinStack task.
---

# VeinStack Review

Run `vstack brief <ATTEMPT>` (or the `brief` tool of the `vstack` MCP server) before anything else. What it prints is the whole assignment: what to read, what counts and how to give the verdict.

The user asks for a review and there is no attempt yet: `vstack delegate <TASK> --kind review --to <provider:model> --why "<why>"`, with another model than the one that wrote it (`vstack models`), and call the T3 tool it prints.
