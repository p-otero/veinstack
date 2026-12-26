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

> **Not released yet.** There is nothing to download. The first version will be 0.1.0, for Windows.

## What it does

- **Board**: the tasks of each project by state, with their agent, cost, acceptance and what waits for you.
- **Task**: the brief, each attempt with its evidence and tokens, screenshots, and approve or reject.
- **Coordinate**: one chat splits the work and hands it to other agents and models. Each one reads its brief from VeinStack,
  by command or by MCP, and you say when another model reviews what they did.
- **Try it**: starts the app of a task from its worktree, with an address and a `.env` of its own, and shows its log. A
  branch with database migrations asks first where they run: a copy, an empty database or the shared one.
- **Environments**: every worktree of a project with its app, the `.env` keys they share and how the app starts.
- **Changes**: branches, commits and worktrees, with fast diffs that load as you read them.
- **Inbox**: questions and deliveries of the agents, answered from one place.
- **Policies and Models**: when a change is reviewed, in one project or in all, and how much of each subscription agents
  leave for you.
- **Telemetry**: tokens, cost and time by model, project and task.
- **Browser and phone**: the same interface as a web page. The phone comes in through your own Tailscale and nobody else's.
- **Local**: the data stays in SQLite on your PC. It reads [T3 Code](https://github.com/pingdotgg/t3code) and Pi, and
  never writes to their files.

## Structure

Every package lives in `src`. Dependencies go one way, from the bottom of this table to the top.

| Package | Holds |
|---|---|
| `contracts`, `domain` | Types and JSON shared by all, and rules without disk, database or processes |
| `sqlite`, `store` | SQLite through the one Windows ships, migrations and all the SQL |
| `diff`, `git`, `sources` | Diffs, git read in the process, T3 Code, Pi, prices and configuration |
| `work`, `usage` | Attempts, review and delivery; consumption, statistics and policy |
| `boarddata`, `board` | What the board shows, its HTTP server and the way in from the phone |
| `kit` | Components that know nothing of the rest: theme, controls, log viewer |
| `view`, `page` | The interface, first without a screen and then drawn with `pkg/ui`, for the window and the browser |
| `desktop`, `web`, `words` | The window, the page in WebAssembly and its selectable text |
| `cli`, `pack`, `packed` | The commands, and how everything travels in one `.exe` |

More in [architecture](docs/architecture.md), [environments per task](docs/environments.md) (both in Spanish) and
[development](docs/development.md).

## Build

It needs a Windows x86-64 build of Blood 0.0.23, LLVM with `lld-link`, the Visual Studio Build Tools for C++, Node 24 and
Python 3.

```powershell
blood pkg fetch
python src/pack/pack.py dist/vstack.exe
dist/vstack.exe app
```

## License

[MIT](LICENSE). Fonts, icons and the packages of Blood keep theirs: [third-party notices](THIRD-PARTY-NOTICES.md).
