// node --no-warnings src/web/check/merge.mjs VSTACK_EXE : how finished tasks get to the main branch with the real program, in invented
// projects with an invented T3 Code that keeps what it is sent. It says who may, what is refused with nothing moved, what a clash does
// by itself, and how many commands three tasks take, by hand and with vstack merge.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2]), dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-merge-"))), home = join(dir, "home")
const put = (name, text) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text) }
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }
const sent = join(dir, "sent.txt"), down = join(dir, "down.txt")
put("home/config.yaml", "serve:\n  autoStart: false\n")
put("t3.cmd", `@echo off\r\nif exist "${down}" (type "${down}" 1>&2 & exit /b 1)\r\necho to %4>>"${sent}"\r\nfindstr "^">>"${sent}"\r\necho {"threadId":"x","messageId":"m1","delivery":"started"}\r\n`)
const soon = new Date(Date.now() + 3600_000).toISOString()
put("t3/caches/harbour.json", JSON.stringify({ instanceId: "harbour", displayName: "harbour", enabled: true, installed: true, models: [{ slug: "gull-5", name: "Gull 5" }], usageLimits: { windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 1, resetsAt: soon }] } }))
const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "t3/userdata/statev2.sqlite"), VSTACK_T3_CLI: join(dir, "t3.cmd"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1", GIT_CONFIG_GLOBAL: join(dir, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" }
put("gitconfig", "[user]\n\tname = Somebody\n\temail = somebody@example.test\n[core]\n\tautocrlf = false\n")
const told = () => existsSync(sent) ? readFileSync(sent, "utf8").replaceAll("\r", "") : ""
const MAIN = "chat:main"

/** A project with its origin, whose suite fails while there is a bad.txt. */
const project = (name, prefix) => {
  const root = join(dir, name), used = { count: 0 }
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim()
  const inside = (folder, thread, args, input = "") => spawnSync(exe, args, { cwd: folder, encoding: "utf8", input, env: { ...env, T3CODE_THREAD_ID: thread } })
  const ask = (...args) => { used.count += 1; return inside(root, MAIN, args) }
  const ok = (...args) => { const made = ask(...args); assert(made.status === 0, `vstack ${args.join(" ")}`, made.stderr + made.stdout); return made.stdout }
  const state = () => [git("for-each-ref", "--format=%(refname) %(objectname)"), git("status", "--porcelain")].join("\n")
  /** Nothing moves when it is refused. */
  const no = (args, ...why) => { const before = state(), made = ask(...args); assert(made.status !== 0, `vstack ${args.join(" ")} is refused`, made.stdout); has(made.stderr + made.stdout, ...why); same(state(), before, "no branch and no file moved"); return made.stdout }
  put(`${name}/lamp.txt`, "off\n")
  put(`${name}/suite.mjs`, `import { existsSync } from "node:fs"\nprocess.exit(existsSync("bad.txt") ? 1 : 0)\n`)
  put(`home/projects/${prefix}.yaml`, `check:\n  steps:\n    - command: '"${process.execPath}" suite.mjs'\n`)
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "start")
  git("init", "-q", "--bare", join(dir, `${name}.git`)); git("remote", "add", "origin", join(dir, `${name}.git`)); git("push", "-q", "-u", "origin", "main")
  ok("init", "--name", name, "--prefix", prefix)
  const write = (tree, file, text) => { writeFileSync(join(tree, file), text); const run = (...args) => execFileSync("git", args, { cwd: tree, encoding: "utf8", env }); run("add", "-A"); run("commit", "-qm", `Write ${file}`) }
  const report = (task, attempt) => { const made = inside(task.tree, task.chat, ["attempt", "report", `${task.key}-${attempt}`, "--kind", "result", "--check", "1=seen"], "RESULT: READY - done\n"); assert(made.status === 0, "it reports", made.stderr); ok("task", "deliver", task.key, "--pass", "all") }
  /** A task done by an agent in its own worktree, and delivered. */
  const task = (branch, file, text) => {
    const key = ok("task", "add", "--title", branch, "--goal", "g", "--acceptance", "a", "--no-ui").match(/\w+-\d+/)[0]
    const own = { key, branch: `feat/${branch}`, tree: join(dir, `${name}-${branch}`), chat: `chat:${name}-${branch}` }
    ok("delegate", key, "--to", "harbour:gull-5", "--why", "x", "--worktree")
    git("worktree", "add", "-q", "-b", own.branch, own.tree, "main")
    const made = inside(own.tree, own.chat, ["brief", `${key}-A1`]); assert(made.status === 0, "it reads its brief", made.stderr)
    write(own.tree, file, text); report(own, "A1")
    return own
  }
  const status = (one) => JSON.parse(inside(root, MAIN, ["task", "show", one.key, "--json"]).stdout).status
  /** Asks for a check and waits for its line; only the asking counts. */
  const check = (...tasks) => {
    const number = ok("check", ...tasks.map((one) => one.branch)).match(/C(\d+)/)[0]
    for (const end = Date.now() + 30_000; Date.now() < end;) { const said = inside(root, MAIN, ["check", "status", number]).stdout; if (/PASS|FAIL|LOST/.test(said)) return said }
    throw Error(`${number} did not end`)
  }
  return { root, git, ask, ok, no, write, report, task, status, check, inside, used }
}

let failed = 0
/** `integration` runs only the stories of that name and `!integration` the others, which follow from one another. */
const only = process.argv[3] ?? "", wanted = (name) => only.startsWith("!") ? !name.includes(only.slice(1)) : name.includes(only)
const story = (name, run) => { if (failed || !wanted(name)) return; try { run(); console.log(`ok   ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message}`) } }
const commands = {}
const began = Date.now()

const quay = project("quay", "QY")
story("nothing is merged without the yes of the person, nor without a check of that same commit", () => {
  const pier = quay.task("pier", "pier.txt", "a pier\n")
  quay.no(["merge", pier.key], "has no yes of the person", "--said")
  quay.no(["merge", pier.key, "--said", "sube el muelle"], "no check has passed on feat/pier@", "vstack check feat/pier")
  same(quay.status(pier), "review", "it still waits")
  quay.write(pier.tree, "bad.txt", "x\n"); quay.no(["merge", pier.key, "--said", "sí"], "but QY-001-A1 delivered")
  quay.ok("attempt", "update", `${pier.key}-A1`, "--add-commit", execFileSync("git", ["rev-parse", "HEAD"], { cwd: pier.tree, encoding: "utf8" }).trim())
  has(quay.check(pier), "FAIL"); quay.no(["merge", pier.key, "--said", "sí"], "C1 failed on feat/pier@")
  quay.ok("task", "reject", pier.key, "--comment", "it is bad"); quay.ok("delegate", pier.key, "--repair-of", `${pier.key}-A1`)
  quay.no(["merge", pier.key, "--said", "sí"], "QY-001-A2 is still")
  rmSync(join(pier.tree, "bad.txt")); quay.write(pier.tree, "pier.txt", "a good pier\n"); quay.report(pier, "A2")
  has(quay.check(pier), "PASS")
  const line = quay.ok("merge", pier.key, "--said", "mergea el muelle")
  has(line, "QY-001 is DONE: feat/pier@", " is in main@", "checked by C2, not pushed.")
  same(line.trim().split("\n").length, 1, "one line")
  same([quay.status(pier), quay.git("status", "--porcelain"), readFileSync(join(quay.root, "pier.txt"), "utf8")], ["done", "", "a good pier\n"], "it is done and its files are there")
  has(quay.ok("task", "show", pier.key, "--events"), "The person said: \"mergea el muelle\"", "merged")
  has(quay.ok("merge", pier.key), "was in main@", "already")
})
story("a check of other files is not enough, and work without a commit is not written over", () => {
  const bell = quay.task("bell", "bell.txt", "a bell\n"), rope = quay.task("rope", "rope.txt", "a rope\n")
  has(quay.check(bell), "PASS"); has(quay.check(rope), "PASS")
  quay.ok("task", "accept", bell.key, "--actor", "user"); quay.ok("task", "accept", rope.key, "--actor", "user")
  quay.ok("merge", bell.key)
  quay.no(["merge", rope.key], "passed on feat/rope@", "not the one of now")
  has(quay.check(rope), "PASS")
  put("quay/rope.txt", "mine\n"); quay.no(["merge", rope.key], "rope.txt")
  same(readFileSync(join(quay.root, "rope.txt"), "utf8"), "mine\n", "what was there stays")
  rmSync(join(quay.root, "rope.txt"))
  // Nobody is on main: only the branch moves.
  quay.git("checkout", "-q", "--detach")
  quay.ok("merge", rope.key)
  assert(!existsSync(join(quay.root, "rope.txt")) && quay.git("ls-tree", "--name-only", "main").includes("rope.txt"), "the branch has it and the checkout is as it was")
  quay.git("checkout", "-q", "main")
  same(quay.git("log", "-1", "--format=%an %s"), "Somebody Merge branch 'feat/rope'", "signed by who commits there")
})
story("a yes is of what the person saw", () => {
  const late = quay.task("late", "late.txt", "late\n")
  quay.ok("task", "accept", late.key, "--actor", "user")
  const at = new Date(Date.now() + 60_000).toISOString()
  writeFileSync(join(late.tree, "more.txt"), "x\n"); execFileSync("git", ["add", "-A"], { cwd: late.tree, env }); execFileSync("git", ["commit", "-qm", "More"], { cwd: late.tree, env: { ...env, GIT_COMMITTER_DATE: at } })
  quay.ok("attempt", "update", `${late.key}-A1`, "--add-commit", quay.git("rev-parse", late.branch))
  quay.no(["merge", late.key], "is newer than the yes of the person")
  has(quay.check(late), "PASS"); quay.ok("merge", late.key, "--said", "eso también")
})
story("a clash goes back by itself to who did it, and comes again without another yes", () => {
  const red = quay.task("red", "lamp.txt", "red\n"), blue = quay.task("blue", "lamp.txt", "blue\n"), green = quay.task("green", "lamp.txt", "green\n")
  has(quay.check(red), "PASS")
  quay.ok("task", "accept", red.key, "--actor", "user"); quay.ok("task", "accept", blue.key, "--said", "me gusta")
  quay.ok("merge", red.key)
  const line = quay.no(["merge", blue.key], `${blue.key} is not merged and nothing moved`, "feat/blue@", "clashes with main@", "lamp.txt", `${blue.key}-A2 solves it`, "which already knows")
  same(line.trim().split("\n").length, 1, "the coordinator reads one line"); commands.clash = line.length
  has(told(), `to ${blue.chat}\n`, `clashes with what main has now, and you go on with it as ${blue.key}-A2`)
  same(quay.status(blue), "working", "it is being done again")
  quay.no(["merge", blue.key], `${blue.key}-A2 is still`)
  const brief = quay.inside(blue.tree, blue.chat, ["brief", `${blue.key}-A2`]).stdout
  has(brief, "lamp.txt", "feat/blue")
  has(quay.inside(blue.tree, blue.chat, ["brief", `${blue.key}-A2`, "--full"]).stdout, "Bring main at", "Write lamp.txt", "do not push")
  spawnSync("git", ["rebase", "main"], { cwd: blue.tree, env }); writeFileSync(join(blue.tree, "lamp.txt"), "red and blue\n")
  execFileSync("git", ["add", "-A"], { cwd: blue.tree, env }); execFileSync("git", ["-c", "core.editor=true", "rebase", "--continue"], { cwd: blue.tree, env, stdio: "ignore" })
  quay.report(blue, "A2")
  quay.no(["merge", blue.key], "no check has passed on feat/blue@")
  has(quay.check(blue), "PASS"); has(quay.ok("merge", blue.key), "is DONE")
  same([quay.status(blue), readFileSync(join(quay.root, "lamp.txt"), "utf8")], ["done", "red and blue\n"], "both are there")
  // T3 Code does not answer, and then it says that the chat is gone.
  writeFileSync(down, "Could not reach the T3 Code server \r\n")
  quay.no(["merge", green.key, "--said", "vale"], `${green.key}-A2 solves it`, "VeinStack tries again by itself")
  quay.ok("attempt", "finish", `${green.key}-A2`, "--status", "cancelled"); writeFileSync(down, "Thread chat:x was not found\r\n")
  quay.no(["merge", green.key, "--said", "vale"], "T3 Code refused the message", "--to <provider:model>")
  rmSync(down)
})
story("integration: an approved task is DONE once somebody merges it, in any of the ways git has", () => {
  const dock = project("dock", "DK"), plain = dock.task("plain", "plain.txt", "plain\n"), moved = dock.task("moved", "moved.txt", "moved\n"), pressed = dock.task("pressed", "pressed.txt", "pressed\n")
  dock.write(pressed.tree, "second.txt", "second\n"); dock.ok("attempt", "update", `${pressed.key}-A1`, "--add-commit", dock.git("rev-parse", pressed.branch))
  const three = [plain, moved, pressed]
  for (const one of three) has(dock.ok("task", "accept", one.key, "--said", "vale"), `${one.key}  review`, "approved, not DONE yet", `on ${one.branch} is not in main`)
  has(dock.ok("coordinate"), "Approved, to merge", ...three.map((one) => one.key))
  same(three.map(dock.status), ["review", "review", "review"], "approved is not DONE")
  dock.write(dock.root, "other.txt", "of somebody else\n")
  dock.git("merge", "-q", "--no-ff", plain.branch); dock.git("cherry-pick", moved.branch); dock.git("merge", "-q", "--squash", pressed.branch); dock.git("commit", "-qm", "Both at once")
  dock.write(dock.root, "pressed.txt", "changed later\n")
  assert(!dock.ok("coordinate").includes("Approved, to merge"), "nothing waits")
  same(three.map(dock.status), ["done", "done", "done"], "merge, rebase and squash")
})
story("integration: each project says its branch, and the tasks that do not match it are listed", () => {
  const pier = project("pier", "PR"), first = pier.task("first", "first.txt", "1\n"), second = pier.task("second", "second.txt", "2\n")
  pier.git("merge", "-q", "--no-ff", first.branch); has(pier.ok("task", "accept", first.key, "--said", "vale"), `${first.key}  done`)
  pier.no(["project", "set", "--branch", "dev"], "dev")
  pier.git("branch", "dev", "main~1"); pier.ok("project", "set", "--branch", "dev")
  has(readFileSync(join(home, "projects/PR.yaml"), "utf8"), "defaultBranch: dev", "suite.mjs")
  has(pier.ok("coordinate"), "NOT merged", first.key, "is not in dev")
  same(pier.status(first), "done", "it says so and changes nothing")
  pier.git("merge", "-q", "--no-ff", second.branch); has(pier.ok("task", "accept", second.key, "--said", "vale"), "is not in dev")
  pier.git("branch", "-f", "dev", "main"); assert(!pier.ok("coordinate").includes("NOT merged"), "dev has it now")
  same(pier.status(second), "done", "in dev it is DONE")
  const third = pier.task("third", "third.txt", "3\n")
  pier.git("checkout", "-q", "dev"); pier.git("merge", "-q", "--no-ff", third.branch)
  has(pier.ok("coordinate"), "Merged and not DONE", third.key); same(pier.status(third), "review", "nobody accepted it")
  const none = pier.task("none", "none.txt", "4\n"); pier.no(["task", "accept", none.key, "--no-merge"], "--reason")
  has(pier.ok("task", "accept", none.key, "--no-merge", "--reason", "it was only a trial"), `${none.key}  done`)
  assert(!pier.ok("coordinate").includes("NOT merged"), "it is not listed as unmerged")
})
story("integration: the branch of an agent that recorded nothing is found", () => {
  const reef = project("reef", "RF"), key = reef.ok("task", "add", "--title", "Paint the hull", "--goal", "g", "--acceptance", "a", "--no-ui").match(/\w+-\d+/)[0], tree = join(dir, "far"), branch = `feat/${key.toLowerCase()}-hull`
  reef.ok("attempt", "start", key, "--kind", "implementation", "--mechanism", "direct", "--provider", "harbour", "--model", "gull-5")
  reef.git("worktree", "add", "-q", "-b", branch, tree, "main"); reef.write(tree, "hull.txt", "red\n")
  reef.ok("attempt", "finish", `${key}-A1`, "--status", "succeeded", "--outcome", "painted"); reef.ok("task", "check", key, "--item", "1", "--result", "pass"); reef.ok("task", "set", key, "--status", "review")
  has(reef.ok("task", "accept", key, "--said", "vale"), `on ${branch} is not in main`)
  const attempt = JSON.parse(reef.ok("attempt", "show", `${key}-A1`, "--json"))
  same([attempt.branch, attempt.commits.at(-1)], [branch, reef.git("rev-parse", branch)], "it is written down")
  reef.git("merge", "-q", "--no-ff", branch); reef.ok("coordinate"); same(reef.status({ key }), "done", "and closes like the others")
})
story("integration: a task goes back to the branch it was given out from, and to another only when somebody says so", () => {
  const bay = project("bay", "BY"); bay.git("checkout", "-qb", "epic"); bay.write(bay.root, "epic.txt", "e\n")
  const made = (name) => { const one = bay.task(name, `${name}.txt`, "x\n"); bay.git("-C", one.tree, "merge", "-q", "epic"); bay.ok("attempt", "update", `${one.key}-A1`, "--add-commit", bay.git("rev-parse", one.branch)); return one }
  const sail = made("sail"), mast = made("mast"), target = (one) => JSON.parse(bay.ok("attempt", "show", `${one.key}-A1`, "--json")).target_branch
  same([target(sail), target(mast)], ["epic", "epic"], "the branch it came from"); bay.git("checkout", "-q", "main")
  const check = (one, base) => { const number = bay.ok("check", one.branch, "--base", base).match(/C(\d+)/)[0]; for (const end = Date.now() + 30_000; Date.now() < end;) { const said = bay.inside(bay.root, MAIN, ["check", "status", number]).stdout; if (/PASS|FAIL|LOST/.test(said)) return said } }
  bay.no(["merge", sail.key, "--said", "vale"], `vstack check ${sail.branch} --base epic`); has(check(sail, "epic"), "PASS")
  has(bay.ok("task", "accept", sail.key, "--said", "vale"), "is not in epic")
  const main = bay.git("rev-parse", "main"); has(bay.ok("merge", sail.key), "is DONE", " is in epic@"); same([bay.git("rev-parse", "main"), bay.status(sail)], [main, "done"], "main did not move")
  has(check(mast, "main"), "PASS"); has(bay.ok("merge", mast.key, "--said", "vale", "--into", "main"), " is in main@"); same(target(mast), "main", "it is written down")
})
/** What T3 Code knows of each chat: the shared ones have no folder of their own and say the branch of the project. */
const chats = () => {
  const file = env.VSTACK_T3_STATE, made = existsSync(file)
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(join(dirname(file), "environment-id"), "env-1\n")
  const db = new DatabaseSync(file)
  if (!made) for (const [name, columns] of Object.entries({
    threads: "thread_id TEXT PRIMARY KEY, title TEXT, created_at TEXT, deleted_at TEXT, archived_at TEXT, payload_json TEXT",
    runs: "run_id TEXT PRIMARY KEY, thread_id TEXT, ordinal INTEGER, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT DEFAULT '{}'",
    nodes: "node_id TEXT PRIMARY KEY, thread_id TEXT, run_id TEXT, kind TEXT, status TEXT",
    turn_items: "turn_item_id TEXT, thread_id TEXT, run_id TEXT, type TEXT, updated_at TEXT, payload_json TEXT DEFAULT '{}'",
    messages: "message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT DEFAULT '{}'",
    subagents: "subagent_id TEXT, thread_id TEXT, run_id TEXT, provider TEXT, child_thread_id TEXT, origin TEXT, started_at TEXT, completed_at TEXT, payload_json TEXT DEFAULT '{}'",
    provider_turns: "provider_turn_id TEXT, thread_id TEXT, provider_thread_id TEXT, node_id TEXT, run_attempt_id TEXT, started_at TEXT, completed_at TEXT, payload_json TEXT DEFAULT '{}'",
    runtime_requests: "runtime_request_id TEXT, thread_id TEXT, node_id TEXT, kind TEXT, status TEXT, created_at TEXT, resolved_at TEXT",
  })) db.exec(`CREATE TABLE orchestration_v2_projection_${name} (${columns})`)
  return { add: (chat, folder, branch) => db.prepare("INSERT INTO orchestration_v2_projection_threads (thread_id, title, created_at, payload_json) VALUES (?, 'x', ?, ?)").run(chat, new Date().toISOString(), JSON.stringify({ worktreePath: folder, branch })), close: () => db.close() }
}
/** A project where agents work in the shared checkout: `hand` gives the task out, `told` is their report from a folder. */
const sharing = (name, prefix, known) => {
  const own = project(name, prefix), t3 = chats(), made = { count: 0 }
  const add = (title) => own.ok("task", "add", "--title", title, "--goal", "g", "--acceptance", "a", "--no-ui").match(/\w+-\d+/)[0]
  const hand = (key, number, more = []) => {
    const chat = `chat:${name}-${++made.count}`; if (known) t3.add(chat, null, "main")
    const line = own.ok("delegate", key, "--to", "harbour:gull-5", "--why", "x", ...more); if (!more.length) has(line, '"isolation":"shared"')
    assert(own.inside(own.root, chat, ["brief", `${key}-${number}`]).status === 0, "it reads its brief"); own.ok("coordinate")
    return chat
  }
  const report = (folder, chat, key, number) => { const said = own.inside(folder, chat, ["attempt", "report", `${key}-${number}`, "--kind", "result", "--check", "1=seen"], "RESULT: READY - done\n"); assert(said.status === 0, "it reports", said.stderr); own.ok("task", "deliver", key, "--pass", "all"); return said.stderr + said.stdout }
  const tree = (branch, from = "main") => { const folder = join(dir, `${name}-${branch.replaceAll("/", "-")}`); own.git("worktree", "add", "-q", "-b", branch, folder, from); return folder }
  const branch = (key, number) => JSON.parse(own.ok("attempt", "show", `${key}-${number}`, "--json")).branch ?? null
  const lands = (key, name) => { const before = own.git("rev-parse", "main"); has(own.check({ branch: name }), "PASS"); has(own.ok("merge", key, "--said", "vale"), "is DONE", `${name}@`, "checked by"); assert(own.git("rev-parse", "main") !== before, "main moved"); own.git("merge-base", "--is-ancestor", name, "main"); same(own.status({ key }), "done", "it is done") }
  const stays = (key, ...why) => { own.no(["merge", key, "--said", "vale"], ...why); same(own.status({ key }), "review", "it is not done") }
  return { ...own, add, hand, report, tree, branch, lands, stays, close: t3.close }
}
for (const known of [true, false]) {
  const said = known ? "T3 Code says main" : "T3 Code says nothing", mark = known ? "K" : "N"
  story(`shared: the branch of the agent is kept and joined, ${said}`, () => {
    const own = sharing(`shore${mark}`, `S${mark}`, known)
    // From a worktree of its own.
    const far = own.add("far"), chat = own.hand(far, "A1"), tree = own.tree("feat/one"); own.write(tree, "one.txt", "1\n")
    own.report(tree, chat, far, "A1"); same(own.branch(far, "A1"), "feat/one", "the branch of its worktree"); own.lands(far, "feat/one")
    // In another branch of the shared folder.
    const near = own.add("near"), here = own.hand(near, "A1"); own.git("checkout", "-qb", "feat/two"); own.write(own.root, "two.txt", "2\n")
    own.report(own.root, here, near, "A1"); own.git("checkout", "-q", "main"); same(own.branch(near, "A1"), "feat/two", "the branch it changed to"); own.lands(near, "feat/two")
    // A second one that goes on in the worktree of the first and reports from the shared folder.
    const again = own.add("again"), first = own.hand(again, "A1", ["--worktree"]), kept = own.tree("feat/three"); own.write(kept, "three.txt", "3\n"); own.report(kept, first, again, "A1")
    own.ok("task", "reject", again, "--comment", "more"); const second = own.hand(again, "A2"); own.write(kept, "four.txt", "4\n")
    own.report(own.root, second, again, "A2"); same(own.branch(again, "A2"), "feat/three", "the branch of the one before, which moved"); own.lands(again, "feat/three")
    // In main itself: there is nothing to move.
    const main = own.add("main"), on = own.hand(main, "A1"); own.write(own.root, "five.txt", "5\n"); own.report(own.root, on, main, "A1")
    has(own.ok("merge", main, "--said", "vale"), "is DONE", "already")
    own.close()
  })
  story(`shared: what nobody knows where it is is not DONE, ${said}`, () => {
    const own = sharing(`reef${mark}`, `R${mark}`, known)
    const lost = own.add("lost"), chat = own.hand(lost, "A1"), tree = own.tree("feat/one"); own.write(tree, "one.txt", "1\n")
    has(own.report(own.root, chat, lost, "A1"), "from the checkout that holds it"); has(own.check({ branch: "feat/one" }), "PASS")
    own.stays(lost, "nobody recorded the branch", "--branch")
    own.ok("attempt", "update", `${lost}-A1`, "--branch", "feat/one"); own.lands(lost, "feat/one")
    // The first is in by hand, and the repair works in a third branch that it does not say.
    const again = own.add("again"), first = own.hand(again, "A1", ["--worktree"]), kept = own.tree("feat/two"); own.write(kept, "two.txt", "2\n"); own.report(kept, first, again, "A1")
    own.ok("task", "reject", again, "--comment", "more"); const second = own.hand(again, "A2"); own.git("merge", "-q", "--no-ff", "feat/two")
    const third = own.tree("fix/third"); own.write(third, "three.txt", "3\n"); own.report(own.root, second, again, "A2"); has(own.check({ branch: "fix/third" }), "PASS")
    own.stays(again, "passed on fix/third@", "which is not there", "--branch fix/third --add-commit")
    own.ok("attempt", "update", `${again}-A2`, "--branch", "fix/third", "--add-commit", own.git("rev-parse", "fix/third")); own.lands(again, "fix/third")
    // The same without a check and with nothing new in main.
    const quiet = own.add("quiet"), one = own.hand(quiet, "A1", ["--worktree"]), place = own.tree("feat/four"); own.write(place, "four.txt", "4\n"); own.report(place, one, quiet, "A1"); own.git("merge", "-q", "--no-ff", "feat/four")
    own.ok("task", "reject", quiet, "--comment", "more"); const two = own.hand(quiet, "A2"); own.write(own.tree("fix/fifth"), "five.txt", "5\n"); own.report(own.root, two, quiet, "A2")
    own.stays(quiet, "did not say where its work is", "--no-merge")
    own.close()
  })
  story(`shared: what others brought to main is not the work of the agent, ${said}`, () => {
    const own = sharing(`bight${mark}`, `B${mark}`, known)
    const other = (name) => { own.git("checkout", "-qb", name); own.write(own.root, `${name}.txt`, "other\n"); own.git("checkout", "-q", "main"); own.git("merge", "-q", "--no-ff", name) }
    // The agent works in a branch that it does not say, and no check has passed on it.
    const lost = (key, number, chat, branch, why) => {
      own.write(own.tree(branch), `${key}.txt`, "mine\n"); own.report(own.root, chat, key, number)
      same(own.branch(key, number), "main", "it recorded main"); own.stays(key, why, `vstack attempt update ${key}-${number} --branch`, "--no-merge")
      own.ok("attempt", "update", `${key}-${number}`, "--branch", branch, "--add-commit", own.git("rev-parse", branch)); own.lands(key, branch)
    }
    const repair = (name, arrives, why) => {
      const key = own.add(name), chat = own.hand(key, "A1", ["--worktree"]), kept = own.tree(`feat/${name}`); own.write(kept, `${name}.txt`, "1\n"); own.report(kept, chat, key, "A1")
      own.ok("task", "reject", key, "--comment", "more"); const second = own.hand(key, "A2"); arrives(`feat/${name}`); lost(key, "A2", second, `fix/${name}`, why)
    }
    repair("joined", (first) => own.git("merge", "-q", "--no-ff", first), "did not say where its work is")
    repair("forward", (first) => own.git("merge", "-q", "--ff-only", first), "did not say where its work is")
    repair("waiting", () => other("one"), "on feat/waiting is not in main")
    const only = own.add("only"), chat = own.hand(only, "A1"); other("two"); lost(only, "A1", chat, "fix/only", "did not say where its work is")
    const main = own.add("main"), on = own.hand(main, "A1"); other("three"); own.write(own.root, "main.txt", "1\n"); own.report(own.root, on, main, "A1")
    has(own.ok("merge", main, "--said", "vale"), "is DONE", "already"); own.close()
  })
}
story("shared: a yes alone closes nothing whose place nobody said", () => {
  const own = sharing("cape", "CP", true)
  const waits = (key, ...why) => { has(own.ok("task", "accept", key, "--said", "vale"), "approved, not DONE yet", ...why); same(own.status({ key }), "review", "it is not done") }
  const joins = (key, number, name) => { own.ok("attempt", "update", `${key}-${number}`, "--branch", name); own.git("merge", "-q", "--no-ff", name); own.ok("coordinate"); same(own.status({ key }), "done", "it closes once its branch is in") }
  const lost = own.add("lost"), chat = own.hand(lost, "A1"), tree = own.tree("feat/one"); own.write(tree, "one.txt", "1\n"); own.report(own.root, chat, lost, "A1")
  waits(lost, `${lost}-A1 did not say where its work is`, `vstack attempt update ${lost}-A1 --branch`); joins(lost, "A1", "feat/one")
  // The first is in by hand, and the repair says main and works in a third branch.
  const again = own.add("again"), first = own.hand(again, "A1", ["--worktree"]), kept = own.tree("feat/two"); own.write(kept, "two.txt", "2\n"); own.report(kept, first, again, "A1")
  own.ok("task", "reject", again, "--comment", "more"); const second = own.hand(again, "A2"); own.git("merge", "-q", "--no-ff", "feat/two")
  own.write(own.tree("fix/third"), "three.txt", "3\n"); own.report(own.root, second, again, "A2"); own.ok("attempt", "update", `${again}-A2`, "--branch", "main")
  waits(again, `${again}-A2 did not say where its work is`); joins(again, "A2", "fix/third")
  const main = own.add("main"), on = own.hand(main, "A1"); own.write(own.root, "four.txt", "4\n"); own.report(own.root, on, main, "A1")
  own.ok("task", "accept", main, "--said", "vale"); same(own.status({ key: main }), "done", "what was done in main closes with the yes")
  own.close()
})
story("shared: a check with the branches of several tasks stops none that is already in", () => {
  const cove = project("cove", "CV"), a = cove.task("a", "a.txt", "a\n"), b = cove.task("b", "b.txt", "b\n")
  has(cove.check(a, b), "PASS"); cove.git("merge", "-q", "--squash", a.branch); cove.git("commit", "-qm", "Both"); has(cove.ok("merge", a.key, "--said", "vale"), "is DONE", "already")
  has(cove.ok("merge", b.key, "--said", "vale"), "is DONE", "checked by C1")
})
story("nothing went out of this computer", () => {
  same(quay.git("ls-remote", "origin").split("\n").filter((one) => one.includes("refs/")).length, 1, "the origin has only its main branch")
  same(quay.git("rev-parse", "origin/main"), quay.git("rev-list", "--max-parents=0", "main"), "where it was")
})
story("three tasks take at most half of the commands", () => {
  const three = (name, prefix) => { const own = project(name, prefix), tasks = [own.task("a", "a.txt", "a\n"), own.task("b", "b.txt", "b\n"), own.task("c", "c.txt", "c\n")]; own.used.count = 0; return { own, tasks } }
  const hand = three("hand", "HD"), tool = three("tool", "TL")
  has(hand.own.check(...hand.tasks), "PASS")
  for (const one of hand.tasks) { hand.own.git("merge", "-q", "--no-ff", one.branch); hand.own.used.count += 1; hand.own.ok("task", "accept", one.key, "--said", "mergea las tres") }
  commands.byHand = hand.own.used.count
  has(tool.own.check(...tool.tasks), "PASS")
  const lines = tool.own.ok("merge", ...tool.tasks.map((one) => one.key), "--said", "mergea las tres").trim().split("\n")
  commands.withMerge = tool.own.used.count
  same(lines.length, 3, "a line for each"); has(lines[0], "C1 ran it with feat/b, feat/c, still to be merged."); assert(!lines[2].includes("still to be merged"), "the last one leaves nothing", lines[2])
  const files = (own) => own.git("rev-parse", "main^{tree}")
  same([files(tool.own), tool.tasks.map(tool.own.status)], [files(hand.own), ["done", "done", "done"]], "and both ways end the same")
  assert(commands.withMerge * 2 <= commands.byHand, "at most half", commands)
})
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
console.log(`commands: ${JSON.stringify(commands)}, in ${Math.round((Date.now() - began) / 1000)} s`)
process.exit(failed ? 1 : 0)
