<p align="center">
  <img src="src/assets/logo/logo-256.png" alt="VeinStack" width="112" />
</p>

<h1 align="center">VeinStack</h1>

<p align="center">
  A full stack on top of <a href="https://github.com/pingdotgg/t3code">T3 Code</a> to run your team of coding agents: a Meta thread that plans and delegates, an overview of every task, and review with proof, screenshots and cost before anything is merged.
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png" />
  <img src="docs/images/board-light.png" alt="The board of a project: tasks in To do, Working, Review, Blocked and Done, each with its model, its cost and how many of its checks passed" />
</picture>

> **It needs T3 Code.** Your agents run there, with the models you have there, such as Claude or GPT. VeinStack runs no model:
> without T3 Code there is no Meta thread, no agents and nothing to review.

It is for whoever works with several coding agents at once, on their own PC, and wants to know what each one did without
reading every chat.

It is one Windows program with the window, the commands for the agents and the page for a browser or a phone. It is written
in pure [Blood](https://github.com/anomalyco/blood): no Electron, no WebView, no Node.

> **Alpha.** It is for Windows only, and commands, screens and data may still change.

## The Meta thread

`/vstack` in a chat of T3 Code makes it the Meta thread of the project: the agent that coordinates the others.

- **It plans.** You say what you want, and it splits it into tasks, each with a goal and a list of checks.
- **It delegates.** It gives each task to one of the models that are on in T3 Code, knowing how much of each subscription is
  left. Each agent reads its brief from VeinStack and reports there, and the Meta thread gets one line.
- **It asks you in the Inbox**, with the options and the one it recommends. Answer there and the chat goes on.
- **It remembers.** Your decisions and limits stay in VeinStack, not only in the chat. When the chat gets long,
  **its context is emptied by itself, in the same chat**, without a turn spent on it: it goes on from its notes, the board and
  how its last turns ended, the agents at work still report to it, and you still see the whole conversation. You can also leave it for when you ask.

## The overview

- **Tasks**: every task of a project by state, as a board, a table or a backlog, with its model, its cost, how many of its
  checks passed and what waits for you.
- **Each task**: its brief, every attempt with its evidence, and the chats that worked on it.
- **Telemetry**: tokens, estimated cost and time by model, project and task.

## The review

Finished work waits for you with what its agent advises, what proves each check and what nobody has checked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/review-dark.png" />
  <img src="docs/images/review-light.png" alt="The review of a task: what its agent advises, what nobody has checked, the checks that passed and the screenshots of what it built, with Approve and Reject" />
</picture>

- **Screenshots and videos** of what each agent built. **Annotate** draws and writes on them, on the diff or on the report,
  and your notes reach the agent that repairs it.
- **`vstack shots`**: takes the screens of a list twice, as they are in the branch the task will be merged into and as the task
  leaves them, and puts what changed in one sheet. For what opens in a browser.
- **Try it**: starts the app of a task from its own copy of the code. A branch with database migrations asks first where they
  run: a copy, an empty database or the shared one.
- **Changes**: the diff of the task, which loads as you read it. A task can change the back and the front in two
  repositories: the review groups the changes by repository, and Try it starts both together.
- **Another model** can review the work before you: only if you ask, after each task, once at the end, or when the Meta thread
  sees the need.
- **`vstack check`**: before a merge, joins the finished branches in a copy and runs your tests over the result, outside the
  chat and without touching any branch. The Meta thread gets one line: passed, or what failed.
- **`vstack merge`**: with your yes and a check that passed, joins the task to the branch it came from and closes it, with a
  pull request or only on your PC: you choose it for each project in **Settings, Git**. A pull request is not merged while a
  check of its is missing. A conflict goes back by itself to the agent that did the task.
- **Done means merged**: an approved task waits as *Approved, to merge* and is done by itself once its work is in the branch
  you chose for the project, however it got there: a merge, a rebase or a squash. The board says which tasks do not match.

You approve it or send it back with your notes.

## The rest of the stack

- **Ideas**: what comes to your mind, in Markdown, for a project or for none, with tags. No agent reads them.
- **Git**: the branches, commits and worktrees of every repository of the project.
- **Environments**: each worktree runs its app with its own address and its own `.env`, so several run at once.
- **Disk**: with under 50 GB free, or 20 GB gone in an hour, every screen says so, and the coordinator too if you want.
  Turn on its watching, which only reads, and it shows what fills the PC by folder and by project, what grew in the last
  hour, day or week, and the chat at work in the folder that grew.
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

## Install

It needs 64-bit Windows, where it has been tried on Windows 11, [git](https://git-scm.com) and
[T3 Code](https://github.com/pingdotgg/t3code), with at least one model turned on there.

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

If your Meta thread runs on Claude, Codex or Pi, it starts lighter: about 30,000 tokens less on Claude, 6,000 on Codex and 14,000 on Pi,
with VeinStack and T3 Code's tools and without a shell. Every other chat starts as before. For that, installing and updating put a small
program of VeinStack in **Command**, in the settings of each of them that you have in T3 Code, unless you wrote one there. That change ends
the chats that work, so VeinStack waits until none does and tells you. `vstack launcher off` undoes it, and so does emptying **Command**;
`vstack launcher` puts it back, and adds an agent that you install later.

If you had a `vstack.exe` of your own somewhere else, the installer says where: its folder goes first in your `PATH`, but
an agent set up with the full path of the old one keeps using it.

Without an installer, put the `vstack.exe` of the same page in a folder of your `PATH` and run `vstack setup`.

**Update.** When the window opens and every hour, VeinStack asks GitHub whether there is a new version, and offers it at the foot of the sidebar: one
press brings it, checks it and puts it in place, and another starts it. `vstack update` does the same in a terminal. Your
tasks and the chats that are open go on. `update.check: false` in `~/.veinstack/config.yaml` stops that question.

**Remove.** From the applications of Windows. It empties **Command** in T3 Code first, so it asks you to wait while chats work. Your tasks stay in `~/.veinstack` until you delete that folder. If you did
not use the installer, run `vstack setup --undo`, which stops the board and unlinks the skill, and delete the program and
`%LOCALAPPDATA%\VeinStack`.

## First steps

In a chat of your project in T3 Code:

```text
/vstack add a health endpoint and show its state on the home page
```

That chat becomes the Meta thread. For a single change without delegating it, `/vstack direct` and what you want: the same
chat does it, and it stays on the board. Asking for it in your own words does the same.

`vstack help` lists every command, and `vstack help <command>` explains one.

### Several repositories

The repositories inside the project's folder are already part of it. Name once each one that is somewhere else, and list or remove them with:

```powershell
vstack project repo list
vstack project repo add C:\work\harbour-web      # --name web to choose how the project calls it
vstack project repo remove web                   # the folder and its work stay
```

A repository belongs to one project. A task that changes several, such as the back and the front, names each one with
`--repo <name>` (repeatable) in `vstack task add` or `vstack task set`. Its review groups the changes by repository, and
changes an agent makes in another repository are recorded when its report names that folder.

**Try it** starts the parts of every repository together, as one environment: the back and the front come up with one
name and port block, each from the branch of its repository. The project's `try` block in
`~/.veinstack/projects/<PREFIX>.yaml` says which repository each part, prepare step or database belongs to with
`repository:`, and each repository keeps its own `.env`; `{url:api}` gives another part's address. A repository the task
did not change starts from its main checkout or from the branch you pick in Try it. See
[environments.md](docs/environments.md#varios-repositorios) for the whole file.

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

Once it passes and you have approved them, `vstack merge OR-004 OR-005` joins both to your main branch.

### With pull requests

A project whose repository is on GitHub can send its work there. It needs [`gh`](https://cli.github.com) with your account signed
in, and your OK once for each project, in **Settings, Git** or telling the Meta thread. Until you give it, nothing leaves your PC.

- The pull request of a task opens by itself when the task gets to review, or when you approve it if you prefer.
- **Local hours**: the days and hours in which nothing goes to a public repository. What you merge meanwhile stays on your PC and
  goes up afterwards in one pull request.
- `vstack git` says how each project goes, and `vstack git set` changes it.

### Where finished work goes

A task is done when its work is in the main branch of the repository. If your project uses another one, say which:

```powershell
vstack project set --branch dev
vstack project set --branch main --repo harbour-web
```

`--branch none` goes back to the main branch. For work that will never be merged:
`vstack task accept OR-006 --no-merge --reason "it was only a trial"`.

## Structure

VeinStack is the Blood version of [NF-Stack](https://github.com/p-otero/nf-stack) and the sibling of
[Vein](https://github.com/p-otero/vein).

Every package lives in `src`. Dependencies go one way, from the bottom of this table to the top.

| Package | Holds |
|---|---|
| `contracts`, `domain` | Types and JSON shared by all, and rules without disk, database or processes |
| `sqlite`, `store` | SQLite through the one Windows ships, migrations and all the SQL |
| `diff`, `git`, `sources` | Diffs, git read in the process, T3 Code, Pi, prices and configuration |
| `shots` | Pictures of the screens of a list in two versions, with the Chrome or Edge of the PC, and what changed |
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

It needs a Windows x86-64 build of Blood 0.0.28, LLVM with `lld-link`, the Visual Studio Build Tools for C++ and
Node 24.

```powershell
blood pkg fetch
blood run vstack.pack.main -- dist/vstack.exe
dist/vstack.exe app
```

## License

[MIT](LICENSE). Fonts, icons and the packages of Blood keep theirs: [third-party notices](THIRD-PARTY-NOTICES.md).
