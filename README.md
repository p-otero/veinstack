<p align="center">
  <img src="src/assets/logo/logo-256.png" alt="VeinStack" width="112" />
</p>

<h1 align="center">VeinStack</h1>

<p align="center">
  The task board for your coding agents. They do the work; you see the proof and decide.
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png" />
  <img src="docs/images/board-light.png" alt="The board of a project: tasks in To do, Working, Review, Blocked and Done, each with its model, its cost and how many of its checks passed" />
</picture>

You ask for something in a chat. One agent, the coordinator, splits it into tasks and hands each one to another agent.
VeinStack keeps what each task must do, who did it, what it cost and how it was checked, and brings you only what needs
you: a question, or finished work to approve.

It is for whoever works with several coding agents at once, on their own PC, and wants to know what each one did without
reading every chat. The agents run in [T3 Code](https://github.com/pingdotgg/t3code), with the models you have there,
such as Claude or GPT. VeinStack runs no model.

It is one Windows program with the window, the commands for the agents and the page for a browser or a phone. It is written
in pure [Blood](https://github.com/anomalyco/blood): no Electron, no WebView, no Node.

> **Alpha.** It is for Windows only, and commands, screens and data may still change.

## How it works

1. **You say what you want.** `/vstack` in a chat of T3 Code makes it the coordinator of the project. On the board it is
   the project's Meta Thread.
2. **It hands out the work.** Each task has a goal and a list of checks. The coordinator picks a model for it and starts
   an agent, which reads its brief from VeinStack.
3. **The agent works and reports.** What it did, the result of each check, what it could not check, its screenshots and
   its commits go to the board. The coordinator gets one line, so its chat stays short.
4. **You decide.** Look at the screenshots, start the app of that branch, read the diff, write notes on top of any of
   them, and approve or send it back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/review-dark.png" />
  <img src="docs/images/review-light.png" alt="The review of a task: what its agent advises, what nobody has checked, the checks that passed and the screenshots of what it built, with Approve and Reject" />
</picture>

## Install

It needs 64-bit Windows, where it has been tried on Windows 11, and [git](https://git-scm.com).
T3 Code is what lets it hand work to agents; without it you still have the board, the
changes and the environments.

1. Download `VeinStack-VERSION-setup.exe` from [Releases](https://github.com/p-otero/veinstack/releases) and run it. It
   installs for you alone, without an administrator: the program in `%LOCALAPPDATA%\Programs\VeinStack`, VeinStack in the
   Start menu, `vstack` in your `PATH` and its skill in `~/.agents` and `~/.claude`. It is not signed, so Windows may warn
   before it opens it; `SHA256SUMS` has what `Get-FileHash` must say of it.
2. In a new terminal, in the folder of a project with git:

```powershell
vstack init    # registers the project
vstack app     # opens the window; vstack serve is the page for the browser
```

3. Give it to your agents, which talk to it over MCP: in the settings of T3 Code, add an MCP server with the command `vstack`
   and the argument `mcp`. Pi keeps its own list: `pi mcp add vstack --exposure direct -- vstack mcp`.

If you had a `vstack.exe` of your own somewhere else, the installer says where: its folder goes first in your `PATH`, but
an agent set up with the full path of the old one keeps using it.

Without an installer, put the `vstack.exe` of the same page in a folder of your `PATH` and run `vstack setup`.

**Update.** When the window opens and every hour, VeinStack asks GitHub whether there is a new version, and offers it at the foot of the sidebar: one
press brings it, checks it and puts it in place, and another starts it. `vstack update` does the same in a terminal. Your
tasks and the chats that are open go on. `update.check: false` in `~/.veinstack/config.yaml` stops that question.

**Remove.** From the applications of Windows. Your tasks stay in `~/.veinstack` until you delete that folder. If you did
not use the installer, run `vstack setup --undo`, which stops the board and unlinks the skill, and delete the program and
`%LOCALAPPDATA%\VeinStack`.

## First steps

**With agents.** In a chat of your project in T3 Code:

```text
/vstack add a health endpoint and show its state on the home page
```

That chat becomes the coordinator. For a single change without handing it out, `/vstack direct` and what you want: the
same chat does it, and it stays on the board. Asking for it in your own words does the same.

**By hand.** Without any agent, to see what a task is:

```powershell
vstack task add --title "Add a health endpoint" --goal "Monitoring can tell whether the API is up" --acceptance "GET /health answers 200" --acceptance "A test covers it"
vstack task list
vstack app
```

`vstack help` lists every command, and `vstack help <command>` explains one.

## What it does

**The work**

- **Board**: the tasks of each project by state, with their model, cost, checks and what waits for you.
- **Coordinator**: it hands each task to one of the models that are on in T3 Code, knowing how much of each
  subscription is left. You say when another model reviews the work: only if you ask, after each task, once at
  the end, or when the coordinator sees the need.
- **Inbox**: the questions of the agents, with their options and the one they recommend. Answer there and the chat goes on.
- **Memory**: your decisions and limits stay in VeinStack, not only in the chat. When the coordinator's chat gets long, it
  notes what is missing and **its context is emptied by itself, in the same chat**: it goes on from its notes and a handover,
  the agents at work still report to it, and you still see the whole conversation. You can also leave it for when you ask.

**The review**

- **Screenshots and videos** of what each agent built. **Annotate** draws and writes on them, on the diff or on the report,
  and your notes reach the agent that repairs it.
- **Try it**: starts the app of a task from its own copy of the code, with its own address and `.env`, next to the others.
  A branch with database migrations asks first where they run: a copy, an empty database or the shared one.
- **Changes and Git**: branches, commits and worktrees, with fast diffs that load as you read them.
- **Several repositories**: a task can change the back and the front, each in its own. The review groups the changes by
  repository, and Try it starts both together.
- **`vstack check`**: joins the finished branches in a copy and runs your tests over the result, outside the chat and without
  touching any branch. The coordinator gets one line: passed, or what failed.

**Your PC**

- **Telemetry**: tokens, estimated cost and time by model, project and task.
- **Disk**: with under 50 GB free every screen says so. Turn on its watching, which only reads, and it shows what fills the
  PC by folder and by project, what grew in the last hour, day or week, and the chat at work in the folder that grew.
- **Phone**: the same board, through your own [Tailscale](https://tailscale.com) and only for your account.
- **Local**: your data stays in SQLite on your PC. VeinStack reads T3 Code and Pi, and never writes to their files.

<table>
  <tr>
    <td width="76%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/disk-dark.png" />
        <img src="docs/images/disk-light.png" alt="Disk: little space is left, the folder that grew 30 GB in an hour and the task whose agent works there" />
      </picture>
    </td>
    <td width="24%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.png" />
        <img src="docs/images/phone-light.png" alt="The same review on a phone" />
      </picture>
    </td>
  </tr>
</table>

The project in these pictures is invented.

### Several repositories

The repositories inside the project's folder are already part of it. Name once each one that is somewhere else:

```powershell
vstack project repo add C:\work\harbour-web
```

### Your tests before a merge

`vstack check` runs what you write in `~/.veinstack/projects/<PREFIX>.yaml`, where the prefix is the one of your tasks, such as
`OR` in `OR-001`:

```yaml
check:
  steps:
    - command: npm ci
    - command: npm test
```

```powershell
vstack check feat/health feat/home
```

## Structure

VeinStack is the Blood version of [NF-Stack](https://github.com/p-otero/nf-stack) and the sibling of
[Vein](https://github.com/p-otero/vein).

Every package lives in `src`. Dependencies go one way, from the bottom of this table to the top.

| Package | Holds |
|---|---|
| `contracts`, `domain` | Types and JSON shared by all, and rules without disk, database or processes |
| `sqlite`, `store` | SQLite through the one Windows ships, migrations and all the SQL |
| `diff`, `git`, `sources` | Diffs, git read in the process, T3 Code, Pi, prices and configuration |
| `disk` | Where the space of a disk is: one pass, then only what changes |
| `work`, `usage` | Attempts, review and delivery; consumption, statistics and policy |
| `check` | The tests of the project over branches joined in a copy, in a process of its own |
| `boarddata`, `board` | What the board shows, its HTTP server and the way in from the phone |
| `kit` | Components that know nothing of the rest: theme, controls, log viewer |
| `view`, `page` | The interface, first without a screen and then drawn with `pkg/ui`, for the window and the browser |
| `desktop`, `web`, `words` | The window, the page in WebAssembly and its selectable text |
| `video`, `mockup` | The videos of a review in the window, and mockups made with the components of a Blood interface |
| `update` | New versions: finding one, bringing it and changing the program while it runs |
| `cli`, `pack`, `packed` | The commands, how everything travels in one `.exe`, and its installer |

More in [architecture](docs/architecture.md), [environments per task](docs/environments.md) (both in Spanish) and
[development](docs/development.md).

## Build

It needs a Windows x86-64 build of Blood 0.0.27, LLVM with `lld-link`, the Visual Studio Build Tools for C++ and
Node 24.

```powershell
blood pkg fetch
blood run vstack.pack.main -- dist/vstack.exe
dist/vstack.exe app
```

## License

[MIT](LICENSE). Fonts, icons and the packages of Blood keep theirs: [third-party notices](THIRD-PARTY-NOTICES.md).
