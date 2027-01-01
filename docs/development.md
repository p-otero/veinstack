# Development

## Build and test

Blood builds from a short path and once at a time per folder. If yours is long, make a junction to it
(`mklink /J C:\v C:\long\path`) and work from there.

| Command | What it does |
|---|---|
| `blood check vstack` and `blood check vstack.desktop` | Types, without running anything |
| `blood test --dev` | The tests of the commands, the server and the interface |
| `blood test --dev --all-reaching vstack.desktop` | Those of the window |
| `blood lint` | Advice; nothing refused may remain |
| `blood run vstack.pack.main -- OUT.exe` | The program with its page, fonts and skill. `--quick` skips the slow optimizations |
| `blood run vstack.pack.main -- installer EXE [FOLDER]` | The installer of that program. It needs Inno Setup 6 |
| `node src/web/check/update.mjs EXE NEWER` | How a program changes while it is used: the board, an agent's MCP and the installer |
| `node src/web/build.mjs FOLDER` | Only the page |
| `node src/web/check/page.mjs FOLDER` | The page as a person would use it, in a Chrome of its own |
| `node src/web/check/live.mjs FOLDER` | The page against an invented server: polling, cuts, copying, and the board on a phone. With an ffmpeg that has quirc it reads the QR code |
| `node src/kit/qr/dev/qr.mjs` | The QR codes, read by ffmpeg's quirc |
| `node src/web/check/coordinate.mjs EXE` | What a coordinator and its agents do, by command and by MCP, with an invented T3 Code: handing out, briefs, reviews, repairs, notes, starting clean, taking over, one task in two repositories, and the checks of joined branches. It ends with how many bytes each of them reads |
| `node --no-warnings src/web/check/ask-card.mjs EXE` | The question of an agent as a card of T3 Code: who gets one, who waits without one, what each button does, the Inbox as the other place to answer, two at once, an agent that is stopped and a T3 Code that closes. The check is the client of the MCP server. `--long` adds the four minutes that Codex waits |
| `node --no-warnings src/web/check/ideas.mjs EXE` | The ideas of a person, on the computer and on a phone: writing, tags, finding, archiving, deleting, a server that starts again, a project that is removed and two places that change the same words. `--shots FOLDER` keeps the screens |
| `node --no-warnings src/web/check/ideas-send.mjs EXE` | An idea that goes to the Meta Thread of its project, with an invented T3 Code: two presses, an answer that never comes, a board that ends half way, T3 Code closed and open again, taking it back, and the task that comes of it. `--shots FOLDER` keeps the screens |
| `node --no-warnings src/web/check/tell.mjs EXE` | The coordinator of a project writes to that of another, with an invented T3 Code: names, folders and repositories, a name written wrong, two called the same, who may write, by MCP, the chat that is opened when nobody coordinates, two at once, an answer that never comes, T3 Code closed and open again, taking it back, and the answer: without a name, to who coordinates then, once; and that the board shows none of it but what the person asked as important, until it is answered. `--shots FOLDER` keeps the screens. What goes to a chat that is about to start clean is in `vstack.clearing_check` |
| `node --no-warnings src/web/check/merge.mjs EXE` | How finished tasks get to the main branch, with an invented T3 Code: who may, what is refused, a clash that goes back to its agent and comes again, and how many commands three tasks take against doing it by hand; and that an approved task is done by itself after a merge, a rebase or a squash made by hand; and that what an agent does in the shared checkout is joined from its own branch or refused, never DONE without it. After the EXE goes the part to run, by the name of its stories: `integration`, `shared`, or `!shared` for the rest. They can run at the same time, also `"says main"` and `"says nothing"` of `shared` |
| `node --no-warnings src/web/check/requests.mjs EXE [WORD]` | How finished work goes out with PRs, by command, by MCP and by the board, against an invented GitHub whose repositories are folders: who allows it, what is refused and why, the local hours, a repair, a cancelled task, and what somebody does in GitHub meanwhile. Nothing reaches a network. `WORD` picks a story |
| `node --no-warnings src/web/check/launcher.mjs EXE LAUNCHER` | What Claude is started with through the launcher, with a Claude of this check itself: which chat is light, what the others keep, a board that cannot be read, who ends whom, and how much later it starts. `EXE` leaves `LAUNCHER` with `vstack launcher` |
| `node --no-warnings src/web/check/command.mjs EXE` | How the launcher gets into the settings of an invented T3 Code and out of them: what it waits for, what it never touches, and what uninstalling does first |
| `node --no-warnings src/web/check/launcher-agents.mjs EXE LAUNCHER` | The same with a Codex and a pi of this check itself: two chats at once in one Codex, what passes as it came, a coordinator that would be left without VeinStack, and how much later they start and answer. Measure with the computer at rest |
| `node --no-warnings src/web/check/link.mjs EXE` | The link of a task, with a window that is this check itself: when it answers and when it does not. `--window` lets the link start the real window for a few seconds |
| `blood run vstack.clearing_check.main -- EXE` | How a long chat starts clean by itself, with `vstack serve` and an invented T3 Code of two providers that is this same program: what it waits for, who writes first, a chat nobody writes to and a question asked only in the chat. With a folder after `EXE` it leaves there the first message of each |
| `node --no-warnings src/web/check/disk-warning.mjs EXE` | What happens when a disk has little free or loses it fast, with `vstack serve`, an invented history and an invented T3 Code: the warning by command, by MCP and on the board, the coordinator that is told and the chat that opens. Of the disk it only asks how much is free. With a folder after `EXE` it leaves there what each one said |
| `node --no-warnings src/web/check/disk-free.mjs EXE [COPIES]` | That `vstack disk free` and its MCP answer at once while a look goes on apart, with an invented T3 Code and its copies: five questions at once, who asks stopped as T3 Code stops an agent, a look that is killed, and a deletion from the board during a look. `--pc FOLDER` keeps the invented computer to use it again: with hundreds of copies it takes minutes to make |
| `node --no-warnings src/web/check/phone.mjs EXE` | The way in from the phone, with a fake Tailscale |
| `node --no-warnings src/web/check/environments.mjs EXE` | The environment of each worktree with an invented shop and a fake Tailscale. It installs Vite from npm |
| `node --no-warnings src/web/check/repositories.mjs EXE` | One app with its API and its page in two repositories: what an agent proposes, the branch that a person picks, and two tasks at once. `--shots FOLDER` keeps the screens |
| `node --no-warnings src/web/check/ask-coordinator.mjs EXE` | Asking the coordinator, from "How it starts", to propose an update, with an invented T3 Code that is also closed for a while. `--shots FOLDER` keeps the screens |
| `node --no-warnings src/web/check/databases.mjs EXE` | Where the migrations of a branch run, with SQLite, a remote server and a fake Docker. `--docker` uses the Docker of this computer with Postgres, MariaDB, MySQL and MongoDB, or only with the one named after it; `--part NAME`, only that story |
| `node --no-warnings src/web/check/services.mjs EXE` | The services of a project, with a fake Docker of Windows and of WSL: who may do what, that nothing starts from a Compose file nobody has read, that no value gets out, and what the person does on the page. `--docker` makes a short walk with the Docker of this computer |
| `node src/web/check/real.mjs FOLDER EXE HOME` | The page against the real program. `NF_STACK` names a checkout of nf-stack, which writes the invented data |
| `blood run vstack.disk_probe.main -- 'C:\' FOLDER [TASKS] [CALM]` | How long the disk engine takes to read a disk, only reading it, with its processor and memory. `follow 'C:\' FOLDER [ROUNDS] [SECONDS]` goes on from there with what changed. Build it with `--release` to compare |
| `node src/samples/run.mjs FOLDER web` | The samples of drawings, diffs, logs and what an agent said |
| [`src/assets/logo`](../src/assets/logo/README.md) | How to draw the logo again in all its sizes |

Tests set a temporary `VSTACK_HOME` and `LOCALAPPDATA`, and a port. Without a port, `vstack serve` takes 4674, where the
real board may be.

Without `VSTACK_HOME` the data is in `~/.veinstack`.

`vstack check <branch>…` runs all of it over the branches joined to `main`. What it runs is in
`~/.veinstack/projects/<PREFIX>.yaml`; for this repository, with the whole path of the `blood.exe` of the version in
`package.lock`, also in `BLOOD`, which is the one that `build.mjs` runs:

```yaml
check:
  env: { BLOOD_CACHE_MAX_GB: "30", BLOOD: 'C:\path\to\blood.exe' }
  steps:
    - command: blood pkg fetch && blood check vstack.main
    - copy: desktop
      command: blood pkg fetch && blood test --dev --timeout=180 --all-reaching vstack.desktop
      again: blood test --dev --failed --timeout=600
    - command: blood test --dev --timeout=180
      again: blood test --dev --failed --timeout=600
    - copy: page
      command: blood pkg fetch && node src/web/build.mjs dist/page
    - copy: page
      command: node src/web/check/page.mjs dist/page
      again: node src/web/check/page.mjs dist/page --failed
    - copy: page
      command: node src/web/check/live.mjs dist/page
      again: node src/web/check/live.mjs dist/page --failed
```

The steps before the first `copy` go first. Then each copy and the rest go at the same time, each in a folder of its own.

`page.mjs`, `live.mjs` and the others that end with `picked=… passed=… failed=…` name each case that failed, and with
`--failed` they repeat only those. Each one keeps its list in `dist/failed`.

## Rules of the code

- A refused operation fails with `vstack.contracts.VstackError { code, message }`. SQL stays in `vstack.store`, with
  bound values.
- Ask for the smallest service (`std.sys.Fs`, `std.sys.Clock`), not `std.sys.Host`. Only `main` and tests provide them.
- `vstack.page` and `vstack.view` never touch the system: they run in the window and in the browser.
- What grows with the data is drawn only while it is in view.
- `vstack.git` gives the same bytes as git. When it does not know, git answers. `VSTACK_GIT=installed` sends everything
  to git.

## Traps of Blood 0.0.30

- `blood check` does not see a broken test file nor a package that nothing reaches; `lint` and `test` do.
- A closure cannot be kept in a `let`, and three levels of nested closures are refused: name the inner part as a `fn`.
- A parameter with a default before a final closure keeps the closure.
- `blocks_input` is `true` by default in an `overlay`.
- In a row, paint the rectangles before the text; otherwise the browser copies the whole window.
- `v.key` is a shortcut of the whole window; `v.on_key` belongs to the node just declared.
- `v.canvas_static` takes 256 strokes and 128 triangles.
- Tests that read files need `test_caps: [.Fs]`.
- `step_with` does not draw again when the state changed outside `dispatch`.
- `pkg/ui` draws a picture without smaller copies of it: give it the size in pixels where it is shown, at a whole pixel.

## One program

`vstack.pack` gives the program its icon and its version, and puts the page, the fonts, the skill, the model traits and
the notices in a resource of the `.exe`, packed with gzip; `vstack.packed` reads them. They are not after its end
because a signature goes there. Windows takes fonts only from files, so the window leaves them in
`%LOCALAPPDATA%\VeinStack\fonts`. The libraries of the window load late: without that every command starts 6 ms slower.

## Release

1. Write the version in `src/cli/version.blood` and its notes in `docs/releases/vVERSION.md`, and merge them.
2. Push the tag `vVERSION`. GitHub runs every test, builds `vstack.exe` and its installer and publishes them with their
   SHA-256. A version with a hyphen, such as `0.1.0-alpha`, is a pre-release: only who runs a pre-release is offered it.

The programs that are out there update from the newest release: it needs an asset named `vstack.exe`, whose digest GitHub
gives. The name of the installer in the applications of Windows, `AppId` in `src/pack/vstack.iss`, never changes.
