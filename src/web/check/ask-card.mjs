// node --no-warnings src/web/check/ask-card.mjs VSTACK_EXE [--long] : a question of an agent as a card of T3 Code, with the real program,
// `vstack serve` and this check as the client of `vstack mcp`: who gets a card, who waits without one, what each button does, the board as
// the other place to answer, and what is left of a question whose agent was stopped or whose T3 Code closed. The T3 Code that sends messages
// is a script that notes them. --long adds the four minutes after which Codex is answered.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { sleep, until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2]), long = process.argv.includes("--long")
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-card-"))), app = join(dir, "tide"), notes = join(dir, "sent.txt")
const put = (name, text) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text) }
const env = { ...process.env, VSTACK_HOME: join(dir, "home"), NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "t3/userdata/statev2.sqlite"), VSTACK_T3_CLI: join(dir, "bin/t3.cmd"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1" }
put("home/config.yaml", "serve:\n  autoStart: false\n")
put("tide/tide.txt", "low\n")
put("bin/t3.cmd", `@"${process.execPath}" "%~dp0t3.mjs" %*\r\n`)
put("bin/t3.mjs", `import { appendFileSync, readFileSync } from "node:fs"
const thread = process.argv.at(-2)
appendFileSync(${JSON.stringify(notes)}, JSON.stringify({ thread, text: readFileSync(0, "utf8") }) + "\\n")
console.log(JSON.stringify({ threadId: thread, messageId: "m", runId: "r", delivery: "started" }))
`)
const git = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd: app, stdio: "ignore" })
git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "low tide")
const did = (args) => { const ran = spawnSync(exe, args, { cwd: app, encoding: "utf8", env: { ...env, T3CODE_THREAD_ID: "" } }); assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr); return ran.stdout }
const sent = () => (existsSync(notes) ? readFileSync(notes, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [])
did(["init", "--name", "tide", "--prefix", "TD"])

const port = await freePort()
const board = spawn(exe, ["serve", "--port", String(port)], { cwd: app, env: { ...env, T3CODE_THREAD_ID: "" }, stdio: "ignore" })
const origin = `http://127.0.0.1:${port}`
await until("the board", async () => (await fetch(origin).catch(() => null))?.ok, 20_000)
const token = (await (await fetch(origin)).text()).match(/"token":"([^"]+)"/)[1]
/** What the page of the board does when the person sends an answer there. */
const answerOnBoard = async (...answers) => {
  const said = await fetch(`${origin}/api/answers`, { method: "POST", headers: { "content-type": "application/json", origin, "x-vstack-board-token": token }, body: JSON.stringify({ answers }) })
  return [said.status, await said.json()]
}
const question = (title) => JSON.parse(did(["question", "list", "--all", "--json"])).find((own) => own.title === title)

const servers = []
const FORMS = { elicitation: { form: {}, url: {} } }
const chat = (thread, name = "claude-code", capabilities = FORMS) => {
  const server = spawn(exe, ["mcp"], { cwd: app, env: { ...env, T3CODE_THREAD_ID: thread }, stdio: ["pipe", "pipe", "ignore"] })
  servers.push(server)
  const heard = []
  let left = "", id = 0
  server.stdout.on("data", (bytes) => { left += bytes; for (let end; (end = left.indexOf("\n")) >= 0; left = left.slice(end + 1)) heard.push(JSON.parse(left.slice(0, end))) })
  const say = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
  if (name === "claude-code" && thread !== "mcp:main") say({ id: "probe", method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name, version: "1" }, "io.modelcontextprotocol/clientCapabilities": capabilities } } })
  say({ id: 0, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities, clientInfo: { name, version: "1" } } })
  say({ method: "notifications/initialized" })
  const cards = () => heard.filter((said) => said.method === "elicitation/create")
  return {
    server, heard, say, cards,
    run: (...commands) => { say({ id: ++id, method: "tools/call", params: { name: "run", arguments: { commands }, _meta: { progressToken: id } } }); return id },
    card: async (nth) => { await until(`card ${nth}`, () => cards().length >= nth); return cards()[nth - 1] },
    press: (card, action) => say({ id: card.id, result: { action, ...(action === "accept" ? { content: {} } : {}) } }),
    answer: async (call) => { const is = (said) => said.id === call && said.result; await until("the answer of a call", () => heard.some(is)); return heard.find(is).result.content[0].text },
    waits: (call) => !heard.some((said) => said.id === call && said.result),
    gone: () => heard.filter((said) => said.method === "notifications/cancelled").map((said) => said.params.requestId),
  }
}
const child = (name) => `thread:delegated-task:command%3Amcp%3A9f%3Adelegate-task%3A${name}`
/** Whether a call ended with this answer, to the question `title` when it is given, and with what the agent does with it. */
const heard = (said, answer, title = "") => new RegExp(`${title && `${title}\\?\\n  `}answer: ${answer}\\nCopy this into the RESULT line [^\\n]*: the person said "${answer}" \\(TD-Q\\d+\\)\\.$`).test(said)
const ask = (title, ...more) => ["question", "ask", "--title", title, ...more]
const BLUES = ["--option", "Navy", "--option", "Sky :: lighter", "--option", "Teal", "--recommend", "2", "--why", "it is seen from afar"]

const stories = {
  async "approve is yes and decline is no, and what follows in the call goes on"() {
    const one = chat(child("yes")), call = one.run(ask("Open the gate?"), ["question", "list", "--all", "--search", "gate"])
    const card = await one.card(1)
    assert(card.params.message.includes("Open the gate?") && card.params.message.includes("Approve = yes  ·  Decline = no"), "the card says what its buttons do", card)
    assert(one.waits(call), "the agent waits")
    assert(did(["question", "list", "--search", "gate"]).includes("Open the gate?\n  its agent is asking the person: do not answer, repeat or mention it"), "who coordinates is told to leave it")
    one.press(card, "accept")
    const said = await one.answer(call)
    assert(/^\[1\] TD-Q\d+ {2}answered in chat {2}Open the gate\?\n {2}answer: Yes\nCopy this into the RESULT line [^\n]*\n\[2\] TD-Q/.test(said), "yes, and the next command", said)
    const again = one.run(ask("Close it?"))
    one.press(await one.card(2), "decline")
    assert(heard(await one.answer(again), "No"), "no")
    same([question("Close it?").answer_text, question("Close it?").closed_by], ["No", "user"], "the board keeps who said it")
  },
  async "the options go by one at a time, the recommended one first"() {
    const one = chat(child("blues")), call = one.run(ask("Which blue?", ...BLUES))
    const first = await one.card(1)
    assert(first.params.message.includes("→ 1. Sky (recommended): lighter\n    2. Navy\n    3. Teal") && first.params.message.includes("Approve = 1. Sky  ·  Decline = see 2. Navy"), "the first card", first)
    one.press(first, "decline")
    const second = await one.card(2)
    assert(second.params.message.includes("→ 2. Navy"), "the second card", second)
    one.press(second, "decline")
    const third = await one.card(3)
    assert(third.params.message.includes("Decline = none of them"), "the last one", third)
    one.press(third, "accept")
    assert(heard(await one.answer(call), "Teal"), "the one that was approved")
  },
  async "none of them leaves it on the board, whose answer comes back in the call and not to the chat too"() {
    const one = chat(child("none")), call = one.run(ask("Which boat?", "--option", "Gull", "--option", "Crab"))
    one.press(await one.card(1), "decline"); one.press(await one.card(2), "decline")
    await sleep(1500)
    assert(one.waits(call) && one.cards().length === 2, "it waits without a card")
    const [status, said] = await answerOnBoard({ question: question("Which boat?").id, text: "The old one" })
    same([status, said.answers[0].outcome], [200, "answered"], "the board takes it")
    assert(heard(await one.answer(call), "The old one"), "the words of the person")
  },
  async "the first answer counts, and the card of the other goes away"() {
    const one = chat(child("race")), call = one.run(ask("Which flag?", "--option", "Red", "--option", "Green"))
    const card = await one.card(1)
    await answerOnBoard({ question: question("Which flag?").id, option: "o2" })
    assert(heard(await one.answer(call), "Green"), "what the board said")
    same(one.gone(), [card.id], "the card is taken away")
    one.press(card, "accept")
    await sleep(500)
    same(question("Which flag?").answer_option, "o2", "a late yes changes nothing")
    const two = chat(child("race2")), other = two.run(ask("Which oar?")), up = await two.card(1), id = question("Which oar?").id
    two.press(up, "accept")
    assert(heard(await two.answer(other), "Yes"), "the card was first")
    same((await answerOnBoard({ question: id, text: "No" }))[1].answers[0].outcome, "refused", "and the board is told so")
  },
  async "dismissing the card answers nothing"() {
    const one = chat(child("cancel")), call = one.run(ask("Which rope?"))
    one.press(await one.card(1), "cancel")
    await sleep(1500)
    assert(one.waits(call) && question("Which rope?").state === "waiting", "it waits on the board")
    await answerOnBoard({ question: question("Which rope?").id, text: "The thick one" })
    assert(heard(await one.answer(call), "The thick one"), "and the board answers")
  },
  async "only Claude, with forms and in a chat that was handed a task, gets a card"() {
    const all = [["plain", chat(child("plain"), "claude-code", {})], ["links", chat(child("links"), "claude-code", { elicitation: { url: {} } })], ["other", chat(child("other"), "somebody")], ["main", chat("mcp:main")], ["codex main", chat("mcp:codex", "codex-mcp-client")]]
    await Promise.all(all.map(async ([name, one]) => {
      const said = await one.answer(one.run(ask(`Delete it, ${name}?`)))
      assert(said.startsWith("asked TD-Q") && said.includes(name.endsWith("main") ? "Put it whole in the chat" : "\nBLOCKED, waiting for TD-Q"), "it is told that it waits in the inbox", said)
      same([one.cards().length, question(`Delete it, ${name}?`).state], [0, "waiting"], `${name} has no card and nobody says yes for the person`)
    }))
  },
  async "Codex and pi wait without a card, and only the board answers them, in their call"() {
    await Promise.all([["codex", "codex-mcp-client"], ["pi", "pi"]].map(async ([name, client]) => {
      const one = chat(child(name), client), call = one.run(ask(`Sell it, ${name}?`, "--option", "Yes", "--option", "No", "--recommend", "1"), ["question", "list", "--all", "--search", `it, ${name}`])
      await until("the question", () => question(`Sell it, ${name}?`))
      await sleep(1500)
      assert(one.waits(call) && one.cards().length === 0, `${name} waits, and T3 Code is asked nothing that it could accept by itself`)
      await answerOnBoard({ question: question(`Sell it, ${name}?`).id, option: "o2" })
      assert(/answer: No\nCopy this into the RESULT line [^\n]*: the person said "No" \(TD-Q\d+\)\.\n\[2\] TD-Q/.test(await one.answer(call)), "what the person said, and the next command")
    }))
  },
  async "a client that nobody has measured goes on, and the answer goes to its chat"() {
    const one = chat(child("unknown"), "somebody"), said = await one.answer(one.run(ask("Which wharf?")))
    assert(!said.includes("Which wharf?") && said.includes("nothing is decided"), "what it repeats does not wake anybody with the question", said)
    await answerOnBoard({ question: question("Which wharf?").id, text: "The old one" })
    await until("the message to its chat", () => sent().some((own) => own.thread === child("unknown") && own.text.includes("The old one")), 40_000)
  },
  async "a client that got tired of waiting leaves its question, and one that was stopped does not"() {
    const one = chat(child("tired"), "pi"), call = one.run(ask("Which mast?")), other = one.run(ask("Which sail?"))
    await until("both questions", () => question("Which mast?") && question("Which sail?"))
    await sleep(500)
    one.say({ method: "notifications/cancelled", params: { requestId: call, reason: "Request timed out" } })
    one.say({ method: "notifications/cancelled", params: { requestId: other, reason: "Request aborted" } })
    await until("the stopped one withdrawn", () => question("Which sail?").state === "withdrawn", 10_000)
    same(question("Which mast?").state, "waiting", "the person can still answer")
    await answerOnBoard({ question: question("Which mast?").id, text: "The tall one" })
    await until("the message to its chat", () => sent().some((own) => own.thread === child("tired") && own.text.includes("The tall one")), 40_000)
  },
  ...(long && {
    async "Codex is answered before it gives up, and then the answer goes to its chat"() {
      const one = chat(child("late"), "codex-mcp-client"), began = Date.now(), call = one.run(ask("Which tide?"))
      await until("the end of the wait", () => !one.waits(call), 280_000)
      const said = await one.answer(call), took = (Date.now() - began) / 1000
      assert(took > 235 && took < 270 && said.includes("\nBLOCKED, waiting for TD-Q"), `before its 300 seconds, at ${took}`, said)
      await answerOnBoard({ question: question("Which tide?").id, text: "The low one" })
      await until("the message to its chat", () => sent().some((own) => own.thread === child("late") && own.text.includes("The low one")), 40_000)
    },
  }),
  async "two agents, and two questions of one agent, each hear their own"() {
    const one = chat(child("left")), two = chat(child("right"))
    const [a, b, c] = [one.run(ask("Left?")), two.run(ask("Right?")), one.run(ask("Left too?"))]
    const [first, right, second] = [await one.card(1), await two.card(1), await one.card(2)]
    one.press(second, "decline"); two.press(right, "accept")
    assert(heard(await two.answer(b), "Yes", "Right") && heard(await one.answer(c), "No", "Left too"), "each its own")
    assert(one.waits(a) && question("Left?").state === "waiting", "and the other still waits")
    one.press(first, "accept")
    assert(heard(await one.answer(a), "Yes", "Left"), "until it is answered")
  },
  async "an agent that is stopped leaves no question behind"() {
    const one = chat(child("stopped")), call = one.run(ask("Which bell?"))
    await one.card(1)
    // T3 Code gives the call up and ends the server in the same moment.
    one.say({ method: "notifications/cancelled", params: { requestId: call, reason: "AbortError: remote-cancel" } })
    one.server.stdin.end()
    await until("its server ended", () => one.server.exitCode !== null)
    same(question("Which bell?").state, "withdrawn", "nobody waits for it")
    const other = chat(child("spared")), given = other.run(ask("Which lamp?"))
    await other.card(1)
    other.say({ method: "notifications/cancelled", params: { requestId: given, reason: "AbortError: remote-cancel" } })
    await until("the question withdrawn", () => question("Which lamp?").state === "withdrawn", 10_000)
    assert((await other.answer(other.run(["question", "list", "--search", "lamp"]))).includes("no questions"), "and a chat that stays open goes on")
  },
  async "T3 Code closes with the question open: it stays, and the answer goes to the chat"() {
    const one = chat(child("closed"))
    one.run(ask("Which pier?"))
    await one.card(1)
    one.press(await one.card(1), "cancel")
    one.server.stdin.end()
    await until("its server ended", () => one.server.exitCode !== null)
    await sleep(500)
    same(question("Which pier?").state, "waiting", "it is still on the board")
    const again = chat(child("closed")), second = again.run(ask("Which pier?"))
    await again.card(1)
    same(JSON.parse(did(["question", "list", "--all", "--json"])).filter((own) => own.title === "Which pier?").length, 1, "asked again it is the same question")
    again.server.kill()
    await until("the second one ended", () => again.server.exitCode !== null || again.server.signalCode !== null)
    assert(again.waits(second), "nobody answered it")
    await answerOnBoard({ question: question("Which pier?").id, text: "The north one" })
    await until("the message to its chat", () => sent().some((own) => own.thread === child("closed") && own.text.includes("The north one")), 40_000)
  },
  async "who coordinates finds the answer where it looks, and a report without it is sent back"() {
    const thread = child("paint"), one = chat(thread)
    did(["task", "add", "--title", "Paint the hut", "--goal", "a hut of a colour", "--acceptance", "It has a colour"])
    did(["attempt", "start", "TD-001", "--kind", "implementation", "--mechanism", "delegate_task", "--strategy", "direct", "--provider", "claudeAgent", "--model", "gull-5"])
    did(["attempt", "update", "TD-001-A1", "--thread-id", thread])
    const report = async (line) => { one.say({ id: `r${line}`, method: "tools/call", params: { name: "run", arguments: { commands: [["attempt", "report", "TD-001-A1", "--kind", "result"]], input: `${line}\nGAPS: none\n1: it is there | hut.txt` } } }); return one.answer(`r${line}`) }
    const call = one.run(ask("Which colour for the hut?"))
    await one.card(1)
    await answerOnBoard({ question: question("Which colour for the hut?").id, text: "Dark red" })
    await one.answer(call)
    const key = question("Which colour for the hut?").key, quote = `the person said "Dark red" (${key})`
    for (const line of ["The hut is red.", `Dark red (${key}): the hut has it.`]) {
      const refused = await report("RESULT: READY - " + line)
      assert(refused.includes("nothing was recorded") && refused.includes(quote), "it is told what is missing, ready to copy", refused)
    }
    const taken = await report(`RESULT: READY - The hut is red; la persona dijo "Dark red" (${key}).`)
    assert(taken.includes("reported result for TD-001-A1"), "in any language", taken)
    const decided = `decided, do not ask it again: the person said "Dark red" (${key}, Which colour for the hut?)`
    assert(did(["task", "show", "TD-001"]).includes(decided) && did(["task", "deliver", "TD-001"]).includes(decided), "the task and its delivery say it")
    assert(/\d+ already answered: vstack question list --all/.test(did(["question", "list"])), "and the list says that there is more")
  },
  async "it says that it lives while it waits"() {
    const one = chat(child("beat"))
    one.run(ask("Which hour?"))
    await one.card(1)
    await until("a sign of life", () => one.heard.some((said) => said.method === "notifications/progress"), 20_000)
  },
}

try {
  const over = await Promise.allSettled(Object.entries(stories).map(async ([name, story]) => { await story(); console.log(`ok  ${name}`) }))
  const wrong = over.flatMap((own, at) => (own.status === "rejected" ? [`NO  ${Object.keys(stories)[at]}\n    ${own.reason.stack}`] : []))
  console.log(wrong.join("\n"))
  same(sent().map((own) => own.thread).sort(), ["closed", ...(long ? ["late"] : []), "tired", "unknown"].map(child), "only the chats whose agent did not wait got a message")
  if (wrong.length) process.exitCode = 1
} finally {
  for (const server of servers) server.kill()
  board.kill()
  await sleep(500)
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
