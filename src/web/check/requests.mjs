// node --no-warnings src/web/check/requests.mjs VSTACK_EXE [WORD] : how finished work goes out with PRs, with the real program, its MCP and
// its board, against an invented GitHub whose repositories are folders. Nothing reaches a network, and no story shares anything with
// another, so they run at once. WORD picks the stories whose name has it.
import { execFileSync, spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { buildFake } from "../../board/fixtures/data-home.mjs"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2]), only = process.argv[3] ?? "", dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-requests-")))
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }
const BOSS = "chat:boss", FAKE = join(import.meta.dirname, "fake-github.mjs"), slashes = (path) => path.replaceAll("\\", "/")
const GH = join(dir, "run-script.exe"); buildFake(GH, join(import.meta.dirname, "run-script.cs"))
const until = async (what, look, ms = 40_000) => { for (const end = Date.now() + ms; ;) { const found = await look(); if (found) return found; if (Date.now() > end) throw Error(`${what} did not happen`); await new Promise((next) => setTimeout(next, 400)) } }

/** A computer of its own with one project that is in the invented GitHub, and whose suite fails while there is a bad.txt. */
const place = async (word, { visibility = "PUBLIC", ways = ["merge", "squash", "rebase"], checks = [["gates", "SUCCESS"]], writers = ["acme"] } = {}) => {
  const own = join(dir, word), home = join(own, "home"), root = join(own, "quay"), bare = join(own, "github/quay.git"), sent = join(own, "sent.txt")
  const put = (name, text) => { mkdirSync(dirname(join(own, name)), { recursive: true }); writeFileSync(join(own, name), text) }
  put("github/github.json", JSON.stringify({ accounts: ["gull", "acme"], repositories: { "acme/quay": { bare, visibility, ways, writers, checks, pulls: [] } } }))
  put("github/github.log", ""); put("home/config.yaml", "serve:\n  autoStart: false\n")
  copyFileSync(GH, join(own, "gh.exe")); put("gh.txt", `${process.execPath}\n${FAKE}\n${join(own, "github")}\n`)
  put("t3.cmd", `@echo off\r\necho to %4>>"${sent}"\r\nfindstr "^">>"${sent}"\r\necho {"threadId":"x","messageId":"m1","delivery":"started"}\r\n`)
  put("gitconfig", `[user]\n\tname = Somebody\n\temail = somebody@example.test\n[core]\n\tautocrlf = false\n[url "${slashes(bare)}"]\n\tinsteadOf = https://github.com/acme/quay.git\n`)
  put("t3/caches/harbour.json", JSON.stringify({ instanceId: "harbour", displayName: "harbour", enabled: true, installed: true, models: [{ slug: "gull-5", name: "Gull 5" }], usageLimits: { windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 1, resetsAt: new Date(Date.now() + 3600_000).toISOString() }] } }))
  const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(own, "nf"), LOCALAPPDATA: join(own, "local"), VSTACK_T3_STATE: join(own, "t3/userdata/statev2.sqlite"), VSTACK_T3_CLI: join(own, "t3.cmd"), NF_T3_STATE: join(own, "none"), VSTACK_PI_SESSIONS: join(own, "pi"), NF_PI_SESSIONS: join(own, "pi"), VSTACK_OFFLINE: "1", VSTACK_GH: join(own, "gh.exe"), VSTACK_TAILSCALE_CLI: join(own, "no-tailscale"), GIT_CONFIG_GLOBAL: join(own, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" }
  delete env.GH_TOKEN; delete env.GITHUB_TOKEN
  const gitIn = (folder, ...args) => execFileSync("git", args, { cwd: folder, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim()
  const git = (...args) => gitIn(root, ...args), there = (...args) => gitIn(bare, ...args)
  const ran = (folder, thread, args, input = "") => new Promise((done) => {
    const child = spawn(exe, args, { cwd: folder, env: { ...env, T3CODE_THREAD_ID: thread } })
    let text = ""
    child.stdout.on("data", (bytes) => (text += bytes)); child.stderr.on("data", (bytes) => (text += bytes)); child.on("close", (code) => done({ bad: code !== 0, text })); child.stdin.end(input)
  })
  const ok = async (...args) => { const made = await ran(root, BOSS, args); assert(!made.bad, `vstack ${args.join(" ")}`, made.text); return made.text }
  const state = () => [git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"), git("status", "--porcelain"), there("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/main")].join("\n")
  /** Nothing moves when it is refused. */
  const no = async (args, ...why) => { const before = state(), made = await ran(root, BOSS, args); assert(made.bad, `vstack ${args.join(" ")} is refused`, made.text); has(made.text, ...why); same(state(), before, "no branch and no file moved"); return made.text }
  put("quay/lamp.txt", "off\n"); put("quay/suite.mjs", `import { existsSync } from "node:fs"\nprocess.exit(existsSync("bad.txt") ? 1 : 0)\n`)
  put("home/projects/QY.yaml", `check:\n  steps:\n    - command: '"${process.execPath}" suite.mjs'\n`)
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "start"); gitIn(own, "init", "-q", "--bare", "-b", "main", bare)
  git("remote", "add", "origin", "https://github.com/acme/quay.git"); git("push", "-q", "-u", "origin", "main")
  await ok("init", "--name", "quay", "--prefix", "QY"); await ok("coordinator", "register", "--thread", BOSS)
  const write = (tree, file, text, message = `Write ${file}`) => { writeFileSync(join(tree, file), text); gitIn(tree, "add", "-A"); gitIn(tree, "commit", "-qm", message) }
  const report = async (task, attempt) => { const made = await ran(task.tree, task.chat, ["attempt", "report", `${task.key}-${attempt}`, "--kind", "result", "--check", "1=seen"], "RESULT: READY - done\n"); assert(!made.bad, "it reports", made.text); await ok("task", "deliver", task.key, "--pass", "all") }
  const task = async (branch, file, text) => {
    const key = (await ok("task", "add", "--title", branch, "--goal", "g", "--acceptance", "a", "--no-ui")).match(/\w+-\d+/)[0]
    const one = { key, branch: `feat/${branch}`, tree: join(own, `quay-${branch}`), chat: `thread:delegated-task:command%3Amcp%3A9f%3Adelegate-task%3A${branch}` }
    await ok("delegate", key, "--to", "harbour:gull-5", "--why", "x", "--worktree")
    git("worktree", "add", "-q", "-b", one.branch, one.tree, "main")
    one.brief = (await ran(one.tree, one.chat, ["brief", `${key}-A1`, "--full"])).text
    write(one.tree, file, text); await report(one, "A1")
    return one
  }
  const check = async (...words) => {
    const number = (await ok("check", ...words)).match(/C(\d+)/)[0]
    const said = await until(number, async () => { const text = await ok("check", "status", number); return /PASS|FAIL|LOST/.test(text) && text }, 60_000)
    has(said, "PASS")
  }
  const github = () => JSON.parse(readFileSync(join(own, "github/github.json"), "utf8")), change = (edit) => { const now = github(); edit(now.repositories["acme/quay"], now); writeFileSync(join(own, "github/github.json"), JSON.stringify(now)) }
  return {
    own, root, home, bare, git, there, ran, ok, no, write, report, task, check, github, change, chat: (thread, args) => ran(root, thread, args),
    pulls: () => github().repositories["acme/quay"].pulls, asked: () => readFileSync(join(own, "github/github.log"), "utf8").trim().split("\n").filter(Boolean),
    allow: () => ok("git", "set", "--merge", "pr", "--said", "sí, sube quay"),
    status: async (one) => JSON.parse(await ok("task", "show", one.key, "--json")).status,
    told: () => existsSync(sent) ? readFileSync(sent, "utf8").replaceAll("\r", "") : "",
    board: () => start(exe, ["serve", "--port", "0"], { cwd: root, env }),
    /** One call of the tool of its MCP, as the chat `thread`. */
    byMcp: (thread, ...commands) => new Promise((done, failed) => {
      const server = spawn(exe, ["mcp"], { cwd: root, env: { ...env, T3CODE_THREAD_ID: thread } }), late = setTimeout(() => failed(Error("no answer by MCP")), 60_000)
      const say = (id, method, params) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
      let left = ""
      server.stdout.on("data", (bytes) => {
        left += bytes
        for (let end; (end = left.indexOf("\n")) >= 0; left = left.slice(end + 1)) {
          const said = JSON.parse(left.slice(0, end))
          if (said.id === 1) { server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`); say(2, "tools/call", { name: "run", arguments: { commands } }) }
          if (said.id === 2) { clearTimeout(late); server.kill(); done({ bad: said.result.isError === true, text: said.result.content[0].text }) }
        }
      })
      say(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } })
    }),
  }
}

/** Hours that hold now and for more than this check takes, in the time of this computer. */
const hoursOfNow = () => {
  const half = (ms) => { const at = new Date(ms); return `${String(at.getHours()).padStart(2, "0")}:${at.getMinutes() < 30 ? "00" : "30"}` }
  return `mon-sun ${half(Date.now() - 1800_000)}-${half(Date.now() + 5400_000)}`
}

const stories = {
  "settings: everything of git is read and changed by MCP, and not by who was given a task": async () => {
    const quay = await place("settings"), file = () => readFileSync(join(quay.home, "config.yaml"), "utf8"), own = () => readFileSync(join(quay.home, "projects/QY.yaml"), "utf8")
    const pier = await quay.task("pier", "pier.txt", "a pier\n")
    has((await quay.byMcp(BOSS, ["git"])).text, "PRs open on review, joined with merge, no local hours", "PR in acme/quay", "as acme", "WAITS for the person's OK")
    for (const words of [["--merge", "pr"], ["--account", "nobody"], ["--local-hours", "mon-thu 8-25"], ["--open", "soon"], ["--commits", "fast"]]) { const before = [file(), own()], made = await quay.byMcp(BOSS, ["git", "set", ...words]); assert(made.bad, `${words} is refused`, made.text); same([file(), own()], before, "nothing is written") }
    for (const words of [["--merge", "pr", "--said", "sí"], ["--merge", "local"], ["--account", "gull"], ["--provider", "github"], ["--open", "approval"], ["--commits", "squash"], ["--local-hours", "mon-thu 08:00-18:00"]]) { const made = await quay.byMcp(BOSS, ["git", "set", ...words]); assert(!made.bad, `${words} by MCP`, made.text) }
    has(file(), "open: approval", "commits: squash", "autoStart: false", "mon", "08:00", "18:00"); has(own(), "merge: local", "account: gull", "provider: github", "suite.mjs")
    has((await quay.byMcp(BOSS, ["git"])).text, "PRs open on approval, joined with squash, local hours mon-thu 08:00-18:00", "on this computer")
    const before = [file(), own()], made = await quay.byMcp(pier.chat, ["git", "set", "--local-hours", "off"])
    assert(made.bad, "who was given a task cannot", made.text); has(made.text, "not change"); same([file(), own()], before, "nothing is written")
    assert(!(await quay.byMcp(pier.chat, ["git"])).bad, "but reads it")
    await quay.byMcp(BOSS, ["git", "set", "--local-hours", "off"]); has((await quay.byMcp(BOSS, ["git"])).text, "no local hours")
    // The same from the page.
    const at = `http://localhost:${await quay.board()}`, token = (await (await fetch(at)).text()).match(/"token":"([^"]+)"/)[1]
    const ask = async (path, change) => { const made = await fetch(`${at}${path}`, change && { method: "POST", headers: { "content-type": "application/json", origin: at, "x-vstack-board-token": token }, body: JSON.stringify(change) }); return { status: made.status, ...(await made.json()) } }
    const first = await ask("/api/settings/git"); same([first.common.open, first.common.commits, first.common.hours.on, first.projects[0].merge, first.projects[0].repository], ["approval", "squash", false, "local", "acme/quay"], "Settings has what the chat said")
    const moved = await ask("/api/settings/git/change", { project: "QY", merge: "pr" }); same([moved.status, moved.projects[0].merge, moved.projects[0].asks, moved.projects[0].allowed.said], [200, "pr", false, "In Settings"], "a press in Settings is the yes")
    same((await ask("/api/settings/git/change", { localHours: { on: true, days: ["fri"], from: "22:00", to: "06:00" } })).common.hours.days, ["fri"], "the hours"); has((await quay.byMcp(BOSS, ["git"])).text, "local hours fri 22:00-06:00", "PR in acme/quay")
    const kept = [file(), own()], bad = await ask("/api/settings/git/change", { project: "QY", account: "nobody" }); same([bad.status, [file(), own()]], [400, kept], "a wrong one changes nothing")
  },
  "checks: nothing is merged without the yes nor with a check missing, and it says which": async () => {
    const quay = await place("checks", { checks: [["Windows quality gates", null], ["lint", "FAILURE"], ["docs", "SKIPPED"]] })
    await quay.allow()
    const pier = await quay.task("pier", "pier.txt", "a pier\n")
    await quay.no(["merge", pier.key], "has no yes of the person"); await quay.no(["merge", pier.key, "--said", "junta el muelle"], "no check has passed on feat/pier@")
    same(quay.pulls(), [], "no PR without a yes and a check")
    await quay.check(pier.branch)
    await quay.no(["merge", pier.key, "--said", "junta el muelle"], `${pier.key} is not merged and nothing moved: PR #1 lacks Windows quality gates (running), lint (failed)`)
    same([quay.pulls()[0].branch, quay.pulls()[0].base, quay.pulls()[0].title, quay.pulls()[0].body, quay.there("rev-parse", "feat/pier")], ["feat/pier", "main", "Write pier.txt", "", quay.git("rev-parse", "feat/pier")], "the PR has what was delivered and nothing of the board")
    quay.change((own) => { own.checks = [["Windows quality gates", "SUCCESS"], ["lint", "SUCCESS"], ["docs", "SKIPPED"]]; own.pulls[0].review = "REVIEW_REQUIRED" })
    await quay.no(["merge", pier.key, "--said", "junta el muelle"], "GitHub asks for a review of somebody else")
    quay.change((own) => { own.pulls[0].review = "APPROVED" })
    writeFileSync(join(quay.root, "pier.txt"), "mine\n"); await quay.no(["merge", pier.key, "--said", "junta el muelle"], "work without a commit in pier.txt"); rmSync(join(quay.root, "pier.txt"))
    const line = await quay.ok("merge", pier.key, "--said", "junta el muelle")
    has(line, `${pier.key} is DONE: PR #1 is merged`, "of acme/quay, checked by C1.")
    same([await quay.status(pier), quay.git("rev-parse", "main"), quay.git("status", "--porcelain"), readFileSync(join(quay.root, "pier.txt"), "utf8"), quay.pulls().length, quay.pulls()[0].way], ["done", quay.there("rev-parse", "main"), "", "a pier\n", 1, "merge"], "both mains are the same")
    assert(quay.asked().every((own) => own.startsWith("acme: ") || own.startsWith("-: auth")), "always as the account of the project", quay.asked().join("\n"))
    assert(!quay.asked().some((own) => /--admin|--auto|--force/.test(own)), "nothing goes over the rules")
    has(await quay.ok("merge", pier.key), "was in main@", "already")
  },
  "permission: a project nobody let out is merged here, and nothing of it leaves": async () => {
    const quay = await place("permission"), pier = await quay.task("pier", "pier.txt", "a pier\n")
    await quay.check(pier.branch); has(await quay.ok("merge", pier.key, "--said", "vale"), "not pushed", "the person has not let the work of quay go to acme/quay")
    same([quay.pulls(), quay.there("for-each-ref", "--format=%(refname:short)")], [[], "main"], "GitHub is as it was")
    await quay.allow()
    // What was merged before the permission has none of its own.
    await quay.no(["merge", "--pending"], "have no yes of the person to go to acme/quay, which anybody can see", "Write pier.txt")
    has(await quay.ok("merge", "--pending", "--said", "sube lo que hay"), "PR #1 is merged", "commits that waited in main are in acme/quay")
    same(quay.git("rev-parse", "main"), quay.there("rev-parse", "main"), "both mains are the same")
    has(await quay.ok("merge", "--pending"), "Nothing waits in main")
  },
  "hours: within them it is merged here, and it goes up together when they end": async () => {
    const quay = await place("hours")
    await quay.allow(); await quay.ok("git", "set", "--local-hours", hoursOfNow())
    const pier = await quay.task("pier", "pier.txt", "a pier\n"), bell = await quay.task("bell", "bell.txt", "a bell\n")
    has(pier.brief, "local hours")
    await quay.check(pier.branch); has(await quay.ok("merge", pier.key, "--said", "vale"), "not pushed: it goes up when the local hours end, at ")
    await quay.no(["merge", "--pending"], "until the local hours end")
    same([quay.pulls(), quay.there("for-each-ref", "--format=%(refname:short)")], [[], "main"], "nothing went out")
    await quay.ok("git", "set", "--local-hours", "off")
    // The board does it by itself: first the one of all, and the other task waits for it.
    await quay.board()
    await until("the PR of what waited", () => quay.pulls().length === 1)
    same([quay.pulls()[0].branch, quay.pulls()[0].title, quay.there("rev-parse", "vstack/pending-main")], ["vstack/pending-main", "Bring main up to date", quay.git("rev-parse", "main")], "all of it in one")
    await until("the line for who coordinates", () => quay.told().includes("vstack merge --pending"), 100_000)
    has(quay.told(), `to ${BOSS}`, "PR #1 takes to main of acme/quay", pier.key)
    await quay.ok("git", "set", "--commits", "squash")
    has(await quay.ok("merge", "--pending"), "PR #1 is merged"); same([quay.pulls()[0].way, quay.git("rev-parse", "main")], ["merge", quay.there("rev-parse", "main")], "always with a commit of both")
    await until("the PR of the other task", () => quay.pulls().length === 2)
    same(quay.pulls()[1].branch, bell.branch, "and then the other task")
  },
  "private: the hours of this computer do not hold what nobody else sees": async () => {
    const quay = await place("private", { visibility: "PRIVATE", ways: ["squash"] })
    await quay.allow(); await quay.ok("git", "set", "--local-hours", hoursOfNow())
    const pier = await quay.task("pier", "pier.txt", "a pier\n"); await quay.check(pier.branch)
    has(await quay.ok("merge", pier.key, "--said", "vale"), "PR #1 is merged")
    same([quay.pulls()[0].way, quay.git("rev-parse", "main"), await quay.status(pier)], ["squash", quay.there("rev-parse", "main"), "done"], "as its repository lets it")
  },
  "review: the board opens the PR by itself, takes the repair to it and closes that of a cancelled task": async () => {
    const quay = await place("review")
    const port = await quay.board()
    const pier = await quay.task("pier", "pier.txt", "a pier\n")
    await new Promise((next) => setTimeout(next, 17_000)); same([quay.pulls(), quay.there("for-each-ref", "--format=%(refname:short)")], [[], "main"], "without the OK nothing goes")
    await quay.allow()
    await until("the PR", () => quay.pulls().length === 1)
    same([await quay.status(pier), quay.pulls()[0].branch], ["review", pier.branch], "it is there before anybody approves")
    await until("the task says it", async () => (await quay.ok("task", "show", pier.key)).includes("Pull request #1 goes to main of acme/quay, which anybody can see"))
    has(await quay.ok("task", "show", pier.key), "https://github.com/acme/quay/pull/1")
    const told = await until("the board says it", async () => { const text = await (await fetch(`http://127.0.0.1:${port}/api/tasks/${pier.key}`)).text(); return text.includes('"pull":{') && text })
    has(told, '"state":"open"', '"repository":"acme/quay"', '"public":true')
    await quay.ok("task", "reject", pier.key, "--comment", "taller"); await quay.ok("delegate", pier.key, "--repair-of", `${pier.key}-A1`)
    quay.write(pier.tree, "pier.txt", "a tall pier\n"); const tall = quay.git("rev-parse", pier.branch); await quay.report(pier, "A2")
    await until("the repair", () => quay.there("rev-parse", pier.branch) === tall); same(quay.pulls().length, 1, "in the same PR")
    await quay.ok("task", "set", pier.key, "--status", "cancelled", "--reason", "no")
    await until("the PR closes", () => quay.pulls()[0].state === "CLOSED"); same(quay.there("rev-parse", pier.branch), tall, "its branch stays")
  },
  "there: a PR that somebody merged on GitHub, one with more than was delivered and one that goes elsewhere": async () => {
    const quay = await place("there")
    await quay.allow()
    const pier = await quay.task("pier", "pier.txt", "a pier\n"), bell = await quay.task("bell", "bell.txt", "a bell\n")
    await quay.check(pier.branch); await quay.check(bell.branch)
    quay.git("push", "-q", "origin", pier.branch, bell.branch)
    quay.change((own) => { for (const [number, one] of [[1, pier], [2, bell]]) own.pulls.push({ number, base: number === 1 ? "main" : "next", branch: one.branch, title: "t", body: "", state: "OPEN" }) })
    await quay.no(["merge", bell.key, "--said", "vale"], "PR #2 goes to next and", "goes to main")
    quay.change((own) => { own.pulls[1].base = "main"; own.pulls[1].draft = true; own.pulls.push({ number: 3, base: "main", branch: bell.branch, title: "t", body: "", state: "OPEN" }) })
    await quay.no(["merge", bell.key, "--said", "vale"], "several PRs open", "#2", "#3")
    await quay.no(["merge", bell.key, "--said", "vale", "--pr", "2"], "PR #2 is a draft"); quay.change((own) => { own.pulls[1].draft = false })
    quay.write(bell.tree, "more.txt", "x\n"); const more = quay.git("rev-parse", bell.branch); quay.git("push", "-q", "origin", bell.branch)
    execFileSync("git", ["reset", "-q", "--hard", "HEAD~1"], { cwd: bell.tree })
    await quay.no(["merge", bell.key, "--said", "vale"], "PR #2 has commits that nobody delivered", more.slice(0, 7))
    const head = quay.there("rev-parse", pier.branch); quay.there("update-ref", "refs/heads/main", head)
    has(await quay.ok("merge", pier.key, "--said", "vale"), "was in main@", "of acme/quay already"); same([quay.git("rev-parse", "main"), await quay.status(pier)], [head, "done"], "the branch here follows")
  },
}

const began = Date.now(), wanted = Object.entries(stories).filter(([name]) => name.includes(only))
const ends = await Promise.all(wanted.map(async ([name, run]) => { try { await run(); console.log(`ok   ${name}`); return true } catch (error) { console.log(`FAIL ${name}\n     ${error.message}`); return false } }))
await stopAll?.()
console.log(`${ends.filter(Boolean).length} of ${ends.length}, in ${Math.round((Date.now() - began) / 1000)} s`)
rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
process.exit(ends.every(Boolean) ? 0 : 1)
