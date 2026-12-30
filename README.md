<p align="center">
  <img src="src/assets/logo/logo-256.png" alt="VeinStack" width="112" />
</p>

<h1 align="center">VeinStack</h1>

<p align="center">
  A task board for coding agents, written in pure <a href="https://github.com/anomalyco/blood">Blood</a>: what each one must do, what it did, what it cost and the evidence that it works.
</p>

---

VeinStack is the Blood version of [NF-Stack](https://github.com/p-otero/nf-stack) and the sibling of
[Vein](https://github.com/p-otero/vein). One Windows program holds the commands that agents run, the window where a
person reviews their work and the page for a browser or a phone. No Electron, no WebView, no Node.

> **Alpha.** It is for Windows only, and commands, screens and data may still change.

## Install

It needs 64-bit Windows, where it has been tried on Windows 11, and [git](https://git-scm.com).
[T3 Code](https://github.com/pingdotgg/t3code) is what lets it hand work to agents; without it you still have the board, the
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
4. In a chat of that project, `/vstack` and what you want makes it the coordinator, and `/vstack direct` does the task there
   and records it. Asking for it in your own words does the same.

If you had a `vstack.exe` of your own somewhere else, the installer says where: its folder goes first in your `PATH`, but
an agent set up with the full path of the old one keeps using it.

Without an installer, put the `vstack.exe` of the same page in a folder of your `PATH` and run `vstack setup`.

**Update.** When the window opens and every hour, VeinStack asks GitHub whether there is a new version, and offers it at the foot of the sidebar: one
press brings it, checks it and puts it in place, and another starts it. `vstack update` does the same in a terminal. Your
tasks and the chats that are open go on. `update.check: false` in `~/.veinstack/config.yaml` stops that question.

**Remove.** From the applications of Windows. Your tasks stay in `~/.veinstack` until you delete that folder. If you did
not use the installer, run `vstack setup --undo`, which stops the board and unlinks the skill, and delete the program and
`%LOCALAPPDATA%\VeinStack`.

## What it does

- **Board**: the tasks of each project by state, with their agent, cost, acceptance and what waits for you.
- **Task**: the brief, each attempt with its evidence and tokens, screenshots, and approve or reject.
- **Coordinate**: one chat splits the work and hands it to other agents and models. Each one reads its brief from VeinStack
  over MCP, and you say when another model reviews what they did.
- **Try it**: starts the app of a task from its worktree, with an address and a `.env` of its own, and shows its log. A
  branch with database migrations asks first where they run: a copy, an empty database or the shared one. With the back
  and the front in two repositories, both start together, and you pick the branch of the one the task did not change.
- **Environments**: every worktree of a project with its app, the `.env` keys they share and how the app starts.
- **Changes**: branches, commits and worktrees, with fast diffs that load as you read them.
- **Inbox**: questions and deliveries of the agents, answered from one place.
- **Policies and Models**: when a change is reviewed, in one project or in all, and how much of each subscription agents
  leave for you.
- **Telemetry**: tokens, cost and time by model, project and task.
- **Browser and phone**: the same interface as a web page. The phone comes in through your own Tailscale and nobody else's.
- **Disk**: what fills the PC, as a map of folders you can enter and by project, and what grew in the last hour, day or
  week. It is off until you turn it on, and only reads. With under 50 GB free every screen says so, and Disk names the
  folder that grew and the chat at work there. Also from the terminal: `vstack disk`.
- **Local**: the data stays in SQLite on your PC. It reads [T3 Code](https://github.com/pingdotgg/t3code) and Pi, and
  never writes to their files.

## Structure

Every package lives in `src`. Dependencies go one way, from the bottom of this table to the top.

| Package | Holds |
|---|---|
| `contracts`, `domain` | Types and JSON shared by all, and rules without disk, database or processes |
| `sqlite`, `store` | SQLite through the one Windows ships, migrations and all the SQL |
| `diff`, `git`, `sources` | Diffs, git read in the process, T3 Code, Pi, prices and configuration |
| `disk` | Where the space of a disk is: one pass, then only what changes |
| `work`, `usage` | Attempts, review and delivery; consumption, statistics and policy |
| `boarddata`, `board` | What the board shows, its HTTP server and the way in from the phone |
| `kit` | Components that know nothing of the rest: theme, controls, log viewer |
| `view`, `page` | The interface, first without a screen and then drawn with `pkg/ui`, for the window and the browser |
| `desktop`, `web`, `words` | The window, the page in WebAssembly and its selectable text |
| `update` | New versions: finding one, bringing it and changing the program while it runs |
| `cli`, `pack`, `packed` | The commands, how everything travels in one `.exe`, and its installer |

More in [architecture](docs/architecture.md), [environments per task](docs/environments.md) (both in Spanish) and
[development](docs/development.md).

## Build

It needs a Windows x86-64 build of Blood 0.0.27, LLVM with `lld-link`, the Visual Studio Build Tools for C++, Node 24 and
Python 3.

```powershell
blood pkg fetch
python src/pack/pack.py dist/vstack.exe
dist/vstack.exe app
```

## License

[MIT](LICENSE). Fonts, icons and the packages of Blood keep theirs: [third-party notices](THIRD-PARTY-NOTICES.md).
