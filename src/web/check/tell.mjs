// node --no-warnings src/web/check/tell.mjs VSTACK_EXE [--only WORD] [--shots FOLDER] : the coordinator of a project tells that of another one something.
// The real program with a home of its own for each case and a T3 Code that is only a script: it can be closed, or take the message and
// then not answer. What arrived is what the chat has. The cases go at the same time, and the longest waits for a retry of the board.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, helpers, option, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), only = option("--only"), shots = option("--shots"), dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-tell-")))
const BOSS = "chat:harbour", GULL = "chat:gull", WORKER = "chat:worker", TOLD = "Version 3 is out: the port is now 4100"
const now = () => new Date().toISOString()

const T3 = `import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { basename } from "node:path"
import { DatabaseSync } from "node:sqlite"
const at = (name) => new URL(name, import.meta.url)
if (existsSync(at("closed"))) { console.error("No running T3 Code server uses C:/harbour/t3."); process.exit(1) }
const words = process.argv.slice(2), opens = words[1] === "start", text = readFileSync(0, "utf8"), id = "m" + process.pid + "-" + Date.now(), chat = opens ? "chat:new-" + id : words.at(-2)
appendFileSync(at("asked"), words.join(" ") + (opens ? " in " + process.cwd() : "") + "\\n")
if (opens && existsSync(at("unknown")) && readFileSync(at("unknown"), "utf8").split("\\n").includes(basename(process.cwd()))) { console.error("No T3 Code project matches '.'. Pass a project id or a path inside a project."); process.exit(1) }
if (existsSync(at("nothing"))) { console.error("fetch failed"); process.exit(1) }
if (opens && existsSync(at("slow"))) await new Promise((done) => setTimeout(done, 3000))
const db = new DatabaseSync(at("statev2.sqlite"), { timeout: 5000 })
if (opens) db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, 'x', NULL, NULL, '{}')").run(chat, text.split("\\n")[0])
db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, 'r1', 'user', ?, ?, ?)").run(id, chat, new Date().toISOString(), new Date().toISOString(), JSON.stringify({ createdBy: "agent", text }))
db.close()
if (existsSync(at("lost"))) { console.error("fetch failed"); process.exit(1) }
console.log(JSON.stringify(opens ? { threadId: chat, projectId: "p", runId: "r1" } : { threadId: chat, messageId: id, delivery: "started", runId: "r1" }))
`
let made = 0
const site = () => {
  const root = join(dir, `${++made}`), home = join(root, "home"), t3 = join(root, "t3"), state = join(t3, "statev2.sqlite")
  for (const folder of [home, t3]) mkdirSync(folder, { recursive: true })
  writeFileSync(join(home, "config.yaml"), "serve:\n  autoStart: false\n")
  writeFileSync(join(t3, "t3.mjs"), T3)
  writeFileSync(join(t3, "t3.cmd"), `@"${process.execPath}" --no-warnings "%~dp0t3.mjs" %*\r\n`)
  writeFileSync(join(t3, "environment-id"), "11111111-2222-4333-8444-555555555555")
  const write = (file, sql) => { const own = new DatabaseSync(file, { timeout: 5000 }); try { own.exec(sql) } finally { own.close() } }
  const read = (file, sql) => { const own = new DatabaseSync(file, { readOnly: true, timeout: 5000 }); try { return own.prepare(sql).all().map((row) => ({ ...row })) } finally { own.close() } }
  write(state, `CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT, ordinal INTEGER, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT DEFAULT '{}');
    INSERT INTO orchestration_v2_projection_threads VALUES ('${BOSS}', 'Harbour works', 'x', NULL, NULL, '{}'), ('${GULL}', 'Gull works', 'x', NULL, NULL, '{}'), ('chat:tide', 'Tide works', 'x', NULL, NULL, '{}');
    INSERT INTO orchestration_v2_projection_runs VALUES ('g1', '${GULL}', 1, 'completed', '2026-01-02T03:00:00.000Z', '2026-01-02T03:04:00.000Z', '{}')`)
  const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(root, "nf"), LOCALAPPDATA: join(root, "local"), USERPROFILE: join(root, "nobody"), HOME: join(root, "nobody"), VSTACK_T3_STATE: state, VSTACK_T3_CLI: join(t3, "t3.cmd"), NF_T3_STATE: join(root, "none"), VSTACK_PI_SESSIONS: join(root, "pi"), NF_PI_SESSIONS: join(root, "pi"), VSTACK_OFFLINE: "1" }
  delete env.T3CODE_THREAD_ID
  const as = (chat) => (chat ? { ...env, T3CODE_THREAD_ID: chat } : env)
  const chat = (who, args, input, cwd = join(root, "harbour")) => { const ran = spawnSync(exe, args, { cwd, encoding: "utf8", input, env: as(who) }); return { bad: ran.status !== 0, text: ran.stdout + ran.stderr } }
  const did = (...given) => { const ran = chat(...given); assert(!ran.bad, `vstack ${given[1].join(" ")}`, ran.text); return ran.text }
  const project = (folder, name, prefix, boss, remote) => {
    const cwd = join(root, folder)
    mkdirSync(cwd, { recursive: true })
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd })
    if (remote) execFileSync("git", ["remote", "add", "origin", remote], { cwd })
    did(null, ["init", "--name", name, "--prefix", prefix], "", cwd)
    if (boss) did(boss, ["coordinate"], "", cwd)
  }
  project("harbour", "Harbour", "HB", BOSS)
  project("gull-app", "GullStudio", "GLS", GULL, "https://example.test/birds/gull-works.git")
  did(BOSS, ["task", "add", "--title", "New port", "--goal", "The port is new", "--acceptance", "It answers"])
  const store = join(home, "veinstack.db")
  const rows = (sql) => read(store, sql)
  const own = {
    root, chat, did, project, as,
    write: (sql) => write(store, sql), rows, t3: (sql) => write(state, sql),
    /** T3 Code opens the chat of `words` when nobody waits for it any more. */
    late: (words) => write(state, `INSERT INTO orchestration_v2_projection_threads VALUES ('chat:late', 'Late', 'x', NULL, NULL, '{}');
      INSERT INTO orchestration_v2_projection_messages VALUES ('late', 'chat:late', 'r9', 'user', '${now()}', '${now()}', '${JSON.stringify({ createdBy: "agent", text: `Coordinator of Reef\n\n${words}` }).replaceAll("'", "''")}')`),
    got: () => read(state, "SELECT thread_id, payload_json FROM orchestration_v2_projection_messages ORDER BY created_at").map((row) => ({ chat: row.thread_id, text: JSON.parse(row.payload_json).text })),
    asked: () => (existsSync(join(t3, "asked")) ? readFileSync(join(t3, "asked"), "utf8").trim().split("\n").length : 0),
    opened: () => (existsSync(join(t3, "asked")) ? readFileSync(join(t3, "asked"), "utf8").split("\n").filter((line) => line.startsWith("thread start")).map((line) => line.split(" in ")[1]) : []),
    unknown: (...folders) => writeFileSync(join(t3, "unknown"), folders.join("\n")),
    seat: (name) => rows("SELECT thread_id FROM coordinators c JOIN projects p ON p.id = c.project_id WHERE p.name = '" + name + "'")[0]?.thread_id ?? null,
    is: (name, on) => (on ? writeFileSync(join(t3, name), "") : rmSync(join(t3, name), { force: true })),
    /** Without waiting for it, so that two go at once. */
    telling: (who, args, cwd) => new Promise((done) => {
      const ran = spawn(exe, args, { cwd: join(root, cwd), env: as(who) })
      let text = ""
      for (const from of [ran.stdout, ran.stderr]) from.on("data", (bytes) => { text += bytes })
      ran.on("close", (code) => done({ bad: code !== 0, text }))
    }),
    tell: (to, ...more) => chat(BOSS, ["coordinator", "tell", to, "--task", "HB-001", "--text", TOLD, ...more]),
    kept: () => ["coordinator_tells", "coordinator_messages"].map((table) => read(store, `SELECT count(*) AS n FROM ${table}`)[0].n),
    serve: async () => { const port = await freePort(); await start(exe, ["serve", "--port", String(port)], { cwd: join(root, "harbour"), env }); return `http://127.0.0.1:${port}/` },
  }
  return own
}
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }
const nothing = (own, ran, code, ...parts) => { assert(ran.bad, "it is refused", ran.text); has(ran.text, ...parts); same([own.kept(), own.got()], [[0, 0], []], `nothing is sent or kept: ${code}`) }

/** One call of the only tool that a light coordinator has. */
const byMcp = (own, commands, input = "") => new Promise((done, failed) => {
  const server = spawn(exe, ["mcp"], { cwd: join(own.root, "harbour"), env: own.as(BOSS) }), late = setTimeout(() => failed(Error("no answer by MCP")), 60_000)
  let left = ""
  const say = (id, method, params) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
  server.stdout.on("data", (bytes) => {
    left += bytes
    for (let end; (end = left.indexOf("\n")) >= 0; left = left.slice(end + 1)) {
      const said = JSON.parse(left.slice(0, end))
      if (said.id === 1) { server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`); say(2, "tools/call", { name: "run", arguments: { commands, input } }) }
      if (said.id === 2) { clearTimeout(late); server.kill(); done({ bad: said.result.isError === true, text: said.result.content[0].text }) }
    }
  })
  say(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } })
})

const cases = {
  "one command finds it, delivers and says where"(own) {
    const ran = own.tell("GullStudio")
    assert(!ran.bad, "it goes", ran.text)
    has(ran.text, "HB-M1 is in the chat that coordinates GullStudio (GLS): “Gull works”", "link: t3code://threads/11111111-2222-4333-8444-555555555555/chat%3Agull", "kept on HB-001")
    const [one, ...more] = own.got()
    same([one.chat, more.length], [GULL, 0], "once, in the chat that coordinates")
    has(one.text, "For the coordinator of GullStudio (GLS). The coordinator of Harbour (HB)", "about its task HB-001 (New port)", `\n\n${TOLD}\n\n`, "not from the person")
    has(own.did(BOSS, ["task", "show", "HB-001"]), "told to other projects:", "HB-M1  to GullStudio (GLS), about HB-001", "arrived", TOLD)
    same(JSON.parse(own.did(BOSS, ["task", "show", "HB-001", "--json"]).split("\n")[0]).told.map((it) => [it.to, it.text, it.state]), [["GullStudio", TOLD, "sent"]], "and so for a program")
    has(own.tell("gullstudio").text, "You already told it this, as HB-M1")
    same(own.got().length, 1, "asked twice, it goes once")
    assert(own.chat(BOSS, ["coordinator", "withdraw", "HB-M1"]).text.includes("had already arrived"), "one that arrived is not taken back")
  },
  async "a coordinator with only the tool of VeinStack does the same"(own) {
    const ran = await byMcp(own, [["coordinator", "tell", "gull-app", "--task", "HB-001", "--text", "-"]], TOLD)
    assert(!ran.bad, "it goes", ran.text)
    has(ran.text, "GullStudio (GLS)", "link: t3code://threads/")
    has(own.got()[0].text, TOLD)
  },
  "the folder and a repository name it too, and a prefix alone does not"(own) {
    nothing(own, own.tell("GLS"), "prefix", "only the prefix of GullStudio", 'coordinator tell "GullStudio"')
    for (const [i, name] of ["GULL-APP", join(own.root, "gull-app"), "Gull-Works", "birds/gull-works"].entries()) {
      const ran = own.chat(BOSS, ["coordinator", "tell", name, "--text", `${TOLD} ${i}`])
      assert(!ran.bad, `${name} is found`, ran.text)
    }
    same(own.got().length, 4, "each arrived")
  },
  "with a slip nothing goes and the closest is said"(own) {
    nothing(own, own.tell("gulestudio"), "slip", "The closest: GullStudio (GLS)", "without asking")
    nothing(own, own.tell("lighthouse"), "unknown", "nor anything like it", "GullStudio (GLS)")
    nothing(own, own.tell("Harbour"), "itself", "the project you coordinate")
  },
  "two called the same are told apart by their prefix"(own) {
    own.project("tide-one", "Tide", "TD", "chat:tide")
    const twice = own.chat(null, ["init", "--name", "tide"], "", (() => { const cwd = join(own.root, "tide-two"); mkdirSync(cwd); execFileSync("git", ["init", "-q"], { cwd }); return cwd })())
    assert(twice.bad && twice.text.includes("a project named 'Tide' already exists"), "a name that only changes in capitals is refused", twice.text)
    own.write(`INSERT INTO projects (id, machine_id, name, prefix, root_path, created_at) VALUES ('old', 'm', 'tide', 'TDB', '${join(own.root, "tide-two").replaceAll("\\", "/")}', '${now()}')`)
    own.did(GULL, ["coordinate", "--take-over"], "", join(own.root, "tide-two"))
    nothing(own, own.tell("tide"), "two", "2 projects are called 'tide'", "Tide (TD)", "tide-one", "Tide works", "tide (TDB)", "tide-two", "last worked 2026-01-02 03:04 UTC", "--prefix TD or TDB")
    nothing(own, own.tell("tide", "--prefix", "GLS"), "other prefix", "GLS is the prefix of GullStudio")
    assert(!own.tell("tide", "--prefix", "td").bad, "name and prefix together send it")
    same(own.got().map((it) => it.chat), ["chat:tide"], "to that one")
  },
  "only who coordinates writes"(own) {
    const args = ["coordinator", "tell", "GullStudio", "--text", TOLD]
    nothing(own, own.chat(WORKER, args), "worker", "only the chat that coordinates Harbour (HB)")
    nothing(own, own.chat(null, args), "nobody", "only the chat that coordinates Harbour (HB)")
    same(own.opened(), [], "and no chat is opened")
  },
  "without a coordinator one is opened, with the message in it"(own) {
    own.project("reef", "Reef", "RF")
    const ran = own.tell("Reef")
    assert(!ran.bad, "it goes", ran.text)
    has(ran.text, "HB-M1 is in a new chat, “Coordinator of Reef”", "Nobody coordinated Reef (RF)", "uses quota", "link: t3code://threads/", "kept on HB-001")
    const [one, ...more] = own.got()
    same([more.length, one.chat, own.opened().length], [0, own.seat("Reef"), 1], "one chat, which coordinates and has it once")
    has(one.text, '[["coordinate","--project","RF"],["models"]]', "For the coordinator of Reef (RF)", TOLD)
    // What the message asks for works in that chat, wherever it is.
    has(own.did(one.chat, ["coordinate", "--project", "RF"], "", own.root), "Reef")
    same(JSON.parse(own.did(BOSS, ["task", "show", "HB-001", "--json"]).split("\n")[0]).told.map((it) => [it.thread, it.state]), [[one.chat, "sent"]], "the task keeps where")
    has(own.tell("reef").text, "You already told it this, as HB-M1")
    const next = own.chat(BOSS, ["coordinator", "tell", "Reef", "--text", "And more"])
    has(next.text, "HB-M2 is in the chat that coordinates Reef")
    same([own.got().map((it) => it.chat), own.opened().length], [[one.chat, one.chat], 1], "the next one goes to the same chat")
  },
  "with its chat archived or deleted a new one is opened"(own) {
    for (const [i, how] of ["archived_at", "deleted_at"].entries()) {
      const before = own.seat("GullStudio")
      own.t3(`UPDATE orchestration_v2_projection_threads SET ${how} = 'x' WHERE thread_id = '${before}'`)
      has(own.chat(BOSS, ["coordinator", "tell", "GullStudio", "--text", `${TOLD} ${i}`]).text, "is in a new chat")
      const now = own.seat("GullStudio")
      same([now === before, own.got().filter((it) => it.chat === now).length, own.got().length, own.opened().length], [false, 1, i + 1, i + 1], `after ${how}, in the new one and once`)
    }
  },
  "a doubtful name opens nothing"(own) {
    own.project("reef", "Reef", "RF")
    own.write(`INSERT INTO projects (id, machine_id, name, prefix, root_path, created_at) VALUES ('old', 'm', 'reef', 'RFB', '${join(own.root, "reef-two").replaceAll("\\", "/")}', '${now()}')`)
    nothing(own, own.tell("reeff"), "slip", "The closest")
    nothing(own, own.tell("RF"), "prefix", "only the prefix")
    nothing(own, own.tell("reef"), "two", "2 projects are called")
    same(own.opened(), [], "no chat is opened")
  },
  async "two at once open one chat, and each arrives once"(own) {
    own.project("reef", "Reef", "RF")
    own.is("slow", true)
    const all = await Promise.all([[BOSS, "harbour"], [GULL, "gull-app"], [BOSS, "harbour"], [GULL, "gull-app"]].map(([who, cwd], i) => own.telling(who, ["coordinator", "tell", "Reef", "--text", `Word ${i}`], cwd)))
    for (const ran of all) assert(!ran.bad, "it is taken", ran.text)
    same(all.filter((ran) => ran.text.includes("is in a new chat")).length, 1, "one of them says that it opened it")
    has(all.find((ran) => !ran.text.includes("is in a new chat")).text, "another message is opening the chat")
    same(own.opened().length, 1, "one chat")
    same([...new Set(own.got().map((it) => it.chat))], [own.seat("Reef")], "all in the one that coordinates")
    same([0, 1, 2, 3].map((i) => own.got().filter((it) => it.text.includes(`\nWord ${i}\n`)).length), [1, 1, 1, 1], "each once")
    same(own.rows("SELECT state FROM coordinator_messages").map((it) => it.state), ["sent", "sent", "sent", "sent"], "and nothing is left waiting")
  },
  async "opened without an answer, it is found and not opened again"(own) {
    own.project("reef", "Reef", "RF")
    own.is("lost", true)
    has(own.tell("Reef").text, "is in a new chat")
    same([own.got().length, own.opened().length, own.got()[0].chat], [1, 1, own.seat("Reef")], "found in that same turn")
  },
  async "one that T3 Code got later is found before trying again"(own) {
    own.project("reef", "Reef", "RF")
    own.is("nothing", true)
    has(own.tell("Reef").text, "T3 Code did not answer", "a new chat, because nobody coordinates it", "do not send it again")
    // It says so of the second one too, which does not open another while the first may have.
    has(own.chat(BOSS, ["coordinator", "tell", "Reef", "--text", "More"]).text, "HB-M2 is kept for Reef")
    same([own.opened().length, own.seat("Reef")], [1, null], "asked once")
    own.is("nothing", false)
    own.late(own.rows("SELECT text FROM coordinator_messages ORDER BY created_at")[0].text)
    await own.serve()
    await until("both to arrive", () => own.rows("SELECT state FROM coordinator_messages").every((it) => it.state === "sent"), 100_000)
    same([own.opened().length, own.seat("Reef"), own.got().map((it) => it.chat)], [1, "chat:late", ["chat:late", "chat:late"]], "no other chat, and what waited is there too")
  },
  "one that may have opened it is not taken back when it did"(own) {
    own.project("reef", "Reef", "RF")
    own.is("nothing", true)
    own.tell("Reef")
    has(own.did(BOSS, ["coordinator", "withdraw", "HB-M1"]), "taken back")
    same([own.kept()[1], own.seat("Reef")], [0, null], "it is gone")
    own.chat(BOSS, ["coordinator", "tell", "Reef", "--text", "Another"])
    own.late(own.rows("SELECT text FROM coordinator_messages")[0].text)
    has(own.chat(BOSS, ["coordinator", "withdraw", "HB-M2"]).text, "had already arrived")
    same(own.seat("Reef"), "chat:late", "and its chat coordinates")
  },
  async "with T3 Code closed the chat is opened when it opens"(own) {
    own.project("reef", "Reef", "RF")
    own.is("closed", true)
    has(own.tell("Reef").text, "T3 Code is not open", "a new chat, because nobody coordinates it")
    await own.serve()
    own.is("closed", false)
    await until("it to arrive", () => own.rows("SELECT state FROM coordinator_messages")[0].state === "sent", 75_000)
    same([own.got().length, own.opened().length, own.got()[0].chat], [1, 1, own.seat("Reef")], "one chat, once")
  },
  "a folder that T3 Code does not know gives way to the other repositories, and none is tried again"(own) {
    own.project("reef", "Reef", "RF")
    const api = join(own.root, "reef-api")
    mkdirSync(api)
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: api })
    own.did(null, ["project", "repo", "add", api], "", join(own.root, "reef"))
    own.unknown("reef", "reef-api")
    const ran = own.tell("Reef")
    has(ran.text, "HB-M1 did not arrive to Reef (RF)", "T3 Code has no project with", "reef-api", "Nothing waits", "solve that in T3 Code")
    same([own.kept(), own.got(), own.opened().length, own.seat("Reef")], [[1, 0], [], 2, null], "each folder once, and nothing is left to send")
    own.unknown("reef")
    has(own.tell("Reef").text, "HB-M2 is in a new chat")
    same(own.opened().slice(2).map((it) => it.split(/[\\/]/).at(-1)), ["reef", "reef-api"], "in the repository that it knows")
    same([own.got().length, own.got()[0].chat], [1, own.seat("Reef")], "once")
  },
  "coordinate names the others and what to do with a wrong name"(own) {
    const text = own.did(BOSS, ["coordinate"])
    has(text, "Other projects here: GullStudio (GLS).", "vstack coordinator tell <its name", "without asking", "Two called the same")
  },
  async "it is answered with one command and no name, to who coordinates then, and until then both are reminded"(own) {
    has(own.tell("GullStudio", "--answer").text, "Its answer comes to this chat by itself")
    has(own.got()[0].text, "no name is needed: vstack coordinator answer HB-M1 --text")
    has(own.did(BOSS, ["coordinate"]), "You wait for the answer of other projects", `HB-M1 to GullStudio (GLS), about HB-001`, TOLD)
    const gull = (...args) => own.chat(GULL, args, "", join(own.root, "gull-app"))
    // Another chat goes on with GullStudio: it knows nothing but what this says.
    own.did("chat:tide", ["coordinate", "--take-over"], "", join(own.root, "gull-app"))
    const late = (...args) => own.chat("chat:tide", args, "", join(own.root, "gull-app"))
    has(late("coordinate").text, "Other projects wait for your answer", "vstack coordinator answer <MESSAGE>", "HB-M1 from Harbour (HB), about HB-001", TOLD)
    assert(gull("coordinator", "answer", "HB-M1", "--text", "Yes").bad, "who no longer coordinates does not answer")
    // And another one goes on with Harbour.
    own.did(WORKER, ["coordinate", "--take-over"])
    const said = late("coordinator", "answer", "hb-m1", "--text", "We use the new port")
    assert(!said.bad, "it goes", said.text)
    has(said.text, "GLS-M1, your answer to HB-M1, is in the chat that coordinates Harbour (HB)", "link: t3code://threads/")
    const last = own.got().at(-1)
    same([last.chat, own.got().length], [WORKER, 2], "to who coordinates now")
    has(last.text, "answers through VeinStack what you told it in HB-M1", "\n\nWe use the new port\n\n", "An answer is not answered")
    for (const text of [own.did(WORKER, ["coordinate"]), late("coordinate").text]) assert(!text.includes("HB-M1 "), "nobody is reminded any more", text)
    has(own.did(WORKER, ["task", "show", "HB-001"]), "GLS-M1 answered", "We use the new port")
    const back = own.chat(WORKER, ["coordinator", "answer", "GLS-M1", "--text", "Thanks"])
    assert(back.bad, "an answer is not answered", back.text)
    has(back.text, "GLS-M1 is itself the answer to HB-M1")
    has(late("coordinator", "answer", "HB-M1", "--text", "We use the new port").text, "nothing went again")
    has(late("coordinator", "answer", "HB-M1", "--text", "No").text, "already has its answer")
    same(own.got().length, 2, "nothing else went")
  },
  "the chat that is opened answers without a name, and an answer opens the one that is missing"(own) {
    own.project("reef", "Reef", "RF")
    has(own.tell("Reef", "--answer").text, "HB-M1 is in a new chat", "uses quota", "Its answer comes to this chat by itself")
    const reef = own.seat("Reef"), from = (...args) => own.chat(reef, args, "", join(own.root, "reef"))
    has(own.got()[0].text, "no name is needed: vstack coordinator answer HB-M1 --text")
    has(from("coordinate").text, "Other projects wait for your answer", "HB-M1 from Harbour (HB)")
    own.t3(`UPDATE orchestration_v2_projection_threads SET archived_at = 'x' WHERE thread_id = '${BOSS}'`)
    const said = from("coordinator", "answer", "HB-M1", "--text", "We use the new port")
    assert(!said.bad, "it goes", said.text)
    has(said.text, "RF-M1, your answer to HB-M1, is in a new chat", "Nobody coordinated Harbour (HB)")
    const last = own.got().at(-1)
    same([last.chat === own.seat("Harbour"), last.chat === BOSS, own.got().length, own.opened().length], [true, false, 2, 2], "to a new chat that coordinates, once")
    has(last.text, "answers through VeinStack what you told it in HB-M1", "We use the new port")
    has(from("coordinator", "answer", "HB-M1", "--text", "We use the new port").text, "nothing went again")
    same(own.opened().length, 2, "and no other chat is opened")
  },
  async "with only the tool of VeinStack it answers too, and with T3 Code closed the answer waits and goes once"(own) {
    own.did(GULL, ["coordinator", "tell", "Harbour", "--text", "Which port?", "--answer"], "", join(own.root, "gull-app"))
    own.is("closed", true)
    const ran = await byMcp(own, [["coordinator", "answer", "GLS-M1", "--text", "-"]], TOLD)
    assert(!ran.bad, "it is kept", ran.text)
    has(ran.text, "HB-M1, your answer to GLS-M1, is kept for GullStudio (GLS)", "T3 Code is not open")
    await own.serve()
    own.is("closed", false)
    await until("the answer to arrive", () => own.rows("SELECT count(*) AS n FROM coordinator_messages WHERE state = 'sent'")[0].n === 2, 75_000)
    same(own.got().map((it) => it.chat), [BOSS, GULL], "each once")
  },
  async "the board shows nothing of what coordinators tell each other but what the person asked as important, until it is answered"(own) {
    if (shots) mkdirSync(shots, { recursive: true })
    const gull = (...args) => own.did(GULL, ["coordinator", ...args], "", join(own.root, "gull-app"))
    const ORDINARY = ["The berths moved to the north pier", "Which colour has the new buoy?", "It is yellow", "Who paints the ferry?"], ASKED = "Ask them which port the ferry uses from May"
    own.did(BOSS, ["coordinator", "tell", "GullStudio", "--task", "HB-001", "--text", ORDINARY[0]])
    own.did(BOSS, ["coordinator", "tell", "GullStudio", "--text", ORDINARY[1], "--answer"])
    gull("answer", "HB-M2", "--text", ORDINARY[2])
    gull("tell", "Harbour", "--text", ORDINARY[3], "--answer")
    const url = await own.serve(), browser = await launch()
    assert(browser, "chrome is installed")
    const pages = []
    try {
      for (const [size, options] of [["pc", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844, touch: true, scale: 2 }]]) {
        for (const color of ["light", "dark"]) {
          for (const prefix of ["HB", "GLS"]) pages.push({ name: `${size}-${color}-${prefix}`, page: await browser.open(`${url}?project=${prefix}&view=inbox`, { ...options, media: { "prefers-color-scheme": color }, before: helpers }) })
        }
      }
      const all = (what, probe) => Promise.all(pages.map(({ name, page }) => until(`${what} in ${name}`, () => probe(page), 20_000)))
      const keep = async (when) => { for (const { name, page } of pages) { await page.settle(400); if (shots) await page.shot(join(shots, `${when}-${name}.png`)) } }
      const words = (page) => page.evaluate("wordsOf().map((own) => own.textContent).join(' ')")
      const quiet = async (when) => {
        for (const { name, page } of pages) { const text = await words(page); for (const one of [...ORDINARY, "Between projects", ASKED]) assert(!text.includes(one), `${when}, ${name} does not show ${one}`, text) }
      }
      await all("nothing waits", (page) => seen(page, "Nothing is waiting for you"))
      await keep("1-ordinary")
      await quiet("with ordinary messages")
      own.did(BOSS, ["coordinator", "tell", "GullStudio", "--task", "HB-001", "--text", ASKED, "--important"])
      await all("what was asked", (page) => seen(page, "Ask them which port"))
      await keep("2-important")
      for (const { name, page } of pages) { const text = await words(page); has(text, "Between projects"); for (const one of ORDINARY) assert(!text.includes(one), `${name} shows only that`, text) }
      gull("answer", "HB-M3", "--text", "4100, the same as now")
      await all("it to go", async (page) => !(await seen(page, "Between projects")))
      await keep("3-answered")
      await quiet("once answered")
      for (const { name, page } of pages) { assert(!(await words(page)).includes("4100"), `${name} does not show the answer`); same(page.errors, [], "errors") }
    } finally { await browser.close() }
  },
  async "taken without an answer, it is not sent twice"(own) {
    own.is("lost", true)
    has(own.tell("GullStudio").text, "not delivered yet", "may have arrived already", "coordinator withdraw HB-M1")
    own.is("lost", false)
    has(own.chat(BOSS, ["coordinator", "withdraw", "HB-M1"]).text, "had already arrived")
    has(own.did(BOSS, ["coordinator", "told"]), "HB-M1", "arrived")
    same([own.got().length, own.asked()], [1, 1], "once")
  },
  async "with T3 Code closed it waits, goes once when it opens, and one taken back never goes"(own) {
    own.is("closed", true)
    has(own.tell("GullStudio").text, "T3 Code is not open", "do not send it again")
    has(own.chat(BOSS, ["coordinator", "tell", "GullStudio", "--text", "Never mind"]).text, "HB-M2")
    has(own.did(BOSS, ["coordinator", "withdraw", "hb-m2"]), "taken back")
    await own.serve()
    own.is("closed", false)
    await until("it to arrive", () => own.rows("SELECT state FROM coordinator_messages")[0].state === "sent", 75_000)
    same([own.got().length, own.got()[0].text.includes(TOLD)], [1, true], "only the one that was not taken back")
    has(own.did(BOSS, ["task", "show", "HB-001"]), "arrived")
  },
}
const failures = []
await Promise.all(Object.entries(cases).filter(([name]) => !only || name.includes(only)).map(async ([name, story]) => {
  try { await story(site()); console.log(`ok  ${name}`) } catch (error) { failures.push(name); console.log(`BAD ${name}\n    ${error.stack}`) }
}))
await stopAll()
rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
console.log(failures.length ? `${failures.length} failed` : "all well")
process.exit(failures.length ? 1 : 0)
