---
name: vstack-meta
description: "Make this chat the VeinStack coordinator of the project: split the work, hand it to other agents, judge what comes back. It never edits the project's code. Use when the user asks to coordinate, or names vstack-meta."
argument-hint: "[what you want done]"
---

# VeinStack Meta

Run `vstack coordinate` (or the `coordinate` tool of the `vstack` MCP server) and follow what it prints: it is up to date with the project, its settings and what is open. Then do what the user asked for. After a compaction, run it again. If it says that another chat already coordinates, ask the user whether this one takes over, and do nothing else until they answer.

What the user says in the chat, and the project's own instructions, win over it.
