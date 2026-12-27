---
name: vstack
description: "Make this chat the VeinStack coordinator of its project: it splits the work, hands it to other agents and judges what comes back. With 'direct', this chat does the task itself and VeinStack records it. Use when the user types /vstack or asks for one of the two."
argument-hint: "[direct] [what you want done]"
---

# VeinStack

Everything is in the `run` tool of the `vstack` MCP server; follow what it answers.

- `/vstack <what>`: call its `run` tool with `{"commands":[["coordinate"],["models"]]}`, then do what the user asked for. After a compaction, call it again.
- `/vstack direct <what>`: call it with `{"commands":[["task","add","--here","--title","…","--goal","<what they will see>","--acceptance","<a check>","--said","<their words, copied>"]]}`, and do what it answers in this chat. For a task that is on the board already: `[["guide","direct"]]`.

What the user says in the chat, and the project's own instructions, win over it. If you do not have that tool, say so: it is added in the MCP settings of T3 Code, or of your own agent, with the command `vstack mcp`.
