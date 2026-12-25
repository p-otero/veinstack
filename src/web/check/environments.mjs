// node --no-warnings src/web/check/environments.mjs VSTACK_EXE : the environment of each worktree against the real program, with an invented
// shop (a page in Vite and an API in Node), a fake Tailscale and gh, and a home and ports of its own. It installs Vite from npm.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { fakeTailscale, OWNER_LOGIN, TAILNET_HOST } from "./fake-tailscale.ts"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, sleep, until } from "./browser.mjs"
import { assert, control, helpers, hit, option, press, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), port = Number(option("--port") ?? 4893)
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-env-"))), tailscale = fakeTailscale()
const home = join(dir, "home"), shop = join(dir, "shop"), one = join(dir, "wt/one"), two = join(dir, "wt/two"), desk = join(dir, "desk")
const put = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}
put(dir, { "home/config.yaml": "serve:\n  autoStart: false\n", "local/.keep": "", "pi/.keep": "", "bin/gh.cmd": "@exit /b 1\r\n" })
const env = {
  ...process.env, ...tailscale.env, VSTACK_HOME: home, LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "nobody.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"),
  VSTACK_T3_CLI: join(dir, "bin/gh.cmd"), VSTACK_OFFLINE: "1", VSTACK_DOCKER_CLI: join(dir, "no-docker.exe"), npm_config_cache: join(process.env.LOCALAPPDATA, "npm-cache"), PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
}
delete env.PORT
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd, env, encoding: "utf8" })
const vstack = (cwd, ...args) => {
  const ran = spawnSync(exe, args, { cwd, env, encoding: "utf8" })
  return { code: ran.status, out: ran.stdout, err: ran.stderr }
}
/** What an agent asks of the server, from a program of its own. */
const askedByAgent = (path, body) => {
  const script = `fetch("http://localhost:${port}${path}", { method: "POST", headers: { origin: "http://localhost:${port}", "x-vstack-board-token": ${JSON.stringify(token)}, "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify(body))} }).then(async (answer) => console.log(JSON.stringify([answer.status, (await answer.json()).code ?? ""])))`
  return JSON.parse(execFileSync(process.execPath, ["-e", script], { cwd: dir, env: { ...env, CLAUDECODE: "1" }, encoding: "utf8" }))
}
const told = (cwd, ...args) => {
  const ran = vstack(cwd, ...args, "--json")
  assert(ran.code === 0, `vstack ${args.join(" ")}`, ran.err)
  return JSON.parse(ran.out)
}
const send = (to, method, path, headers, body) => new Promise((done, failed) => {
  const sent = request({ host: "127.0.0.1", port: to, method, path, headers }, (response) => {
    const chunks = []
    response.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
      const text = Buffer.concat(chunks).toString()
      done({ status: response.statusCode, headers: response.headers, text, json: /json/.test(response.headers["content-type"]) ? JSON.parse(text) : null })
    })
  })
  sent.on("error", failed).end(body)
})
const far = `${TAILNET_HOST}:${port}`
let token = ""
const seats = { here: { host: `localhost:${port}`, origin: `http://localhost:${port}` }, phone: { host: far, origin: `http://${far}`, "tailscale-user-login": OWNER_LOGIN } }
const said = []
const get = async (path, seat = "here") => {
  const answer = await send(port, "GET", path, seats[seat])
  said.push(answer.text)
  return answer
}
const post = async (path, body, seat = "here") => {
  const answer = await send(port, "POST", path, { ...seats[seat], "x-vstack-board-token": token, "content-type": "application/json" }, JSON.stringify(body))
  if (!path.endsWith("/reveal")) said.push(answer.text)
  return answer
}
const good = async (asked, what) => {
  const answer = await asked
  assert(answer.status === 200, what, [answer.status, answer.text])
  return answer.json
}
const settled = (key, state = "ready") => until(`${key} to be ${state}`, async () => {
  const { run } = await good(get(`/api/tasks/${key}/try`), "the app")
  assert(!run || run.state === state || !["failed", "ended", "stopped"].includes(run.state), `${key} ended`, run)
  return run?.state === state && run
}, 120_000)
const portOf = (url) => Number(new URL(url).port)
const visit = (url, path = "/") => send(portOf(url), "GET", path, { host: new URL(url).host })
const isOpen = (number) => send(number, "GET", "/", { host: "localhost" }).then(() => true, () => false)
const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
/** The page of a task, on «Try it». */
const tryIt = (key) => chrome.open(`http://localhost:${port}/?project=SH&task=${key}&tab=try`, { before: helpers })
const change = (key, ...changes) => good(post(`/api/tasks/${key}/env/change`, { changes }), "a change")
const keyOf = (view, name) => view.files.flatMap((file) => file.keys.map((own) => ({ ...own, file: file.path }))).find((own) => own.key === name)

const API = `import { createServer } from "node:http"
console.log("the key is " + process.env.SHOP_SECRET)
const server = createServer((request, response) => {
  response.setHeader("access-control-allow-origin", process.env.CORS_ORIGIN ?? "")
  response.setHeader("access-control-allow-credentials", "true")
  if (request.url === "/login") response.setHeader("set-cookie", "session=" + process.env.GREETING)
  response.setHeader("content-type", "application/json")
  response.end(JSON.stringify({ greeting: process.env.GREETING, origin: process.env.CORS_ORIGIN, secret: process.env.SHOP_SECRET, mail: process.env.MAIL_FROM, cookie: request.headers.cookie ?? "" }))
})
server.listen(process.env.PORT ?? 3001, "127.0.0.1")
`
const WINDOW = `Add-Type -AssemblyName System.Windows.Forms
Write-Host "opening"
$form = New-Object Windows.Forms.Form
$form.Text = "Invented window"
[void]$form.ShowDialog()
`
let chrome = null
const COMMON = "# Keys of the shop\r\nSHOP_SECRET='common-secret-value'   # do not share\r\nGREETING=hello\r\n\r\nCORS_ORIGIN=http://localhost:5173\r\nPORT=3001\r\n"

try {
  put(shop, {
    ".gitignore": "node_modules\n.env\n.env.local\npackage-lock.json\n",
    "package.json": JSON.stringify({ name: "shop", private: true, workspaces: ["apps/*"], devDependencies: { vite: "8.3.8" } }),
    "apps/web/package.json": JSON.stringify({ name: "web", private: true, type: "module", scripts: { dev: "vite" }, devDependencies: { vite: "8.3.8" } }),
    "apps/web/index.html": "<title>Shop</title><h1>Shop</h1><script type=module src=/main.js></script>",
    "apps/web/main.js": "document.title = 'asks ' + import.meta.env.VITE_API_URL\nfetch(import.meta.env.VITE_API_URL + '/login', { credentials: 'include' }).then((r) => r.json()).then(({ greeting }) => { document.querySelector('h1').textContent = greeting })\n",
    "apps/api/package.json": JSON.stringify({ name: "api", private: true, type: "module", scripts: { dev: "node --env-file-if-exists=.env src/index.js" } }),
    "apps/api/src/index.js": API,
    "apps/api/.env.example": "SHOP_SECRET=\nGREETING=\n",
  })
  git(shop, "init", "-q", "-b", "main")
  git(shop, "add", "-A")
  git(shop, "commit", "-qm", "A shop")
  put(shop, { "apps/api/.env": COMMON, "apps/web/.env.local": "VITE_API_URL=http://localhost:3001\n" })
  git(shop, "worktree", "add", "-q", "-b", "feat/one", one)
  git(shop, "worktree", "add", "-q", "-b", "feat/two", two)
  put(two, { "apps/api/.env": "SHOP_SECRET=written-by-hand\nGREETING=hello\nMINE=kept\nPORT=3001\n" })

  told(shop, "init", "--name", "Shop", "--prefix", "SH")
  for (const [key, tree] of [["SH-001", one], ["SH-002", two]]) {
    told(shop, "task", "add", "--title", `Work on ${key}`, "--goal", "g", "--acceptance", "it works", "--authorization", "{}")
    told(shop, "attempt", "start", key, "--kind", "implementation", "--mechanism", "direct", "--provider", "codex", "--model", "some", "--override", "--reason", "a check")
    told(shop, "attempt", "update", `${key}-A1`, "--worktree", tree, "--branch", key === "SH-001" ? "feat/one" : "feat/two")
  }

  const listed = told(one, "env")
  same(listed.environment.name, "sh-001", "the name of the worktree")
  same(listed.environment.addresses.map((own) => own.part), ["api", "web"], "its parts")
  const [apiOne, webOne] = listed.environment.addresses.map((own) => own.port)
  const text = readFileSync(join(one, "apps/api/.env"), "utf8")
  same(text, COMMON.replace("http://localhost:5173", `http://sh-001.localhost:${webOne}`).replace("3001", apiOne), "the common file with its own addresses")
  same(git(one, "status", "--porcelain"), "", "git sees nothing new")
  const human = vstack(one, "env")
  assert(human.out.includes("SHOP_SECRET") && !human.out.includes("common-secret-value"), "vstack env shows no value", human.out)
  const passed = vstack(join(one, "apps/api/src"), "run", "--", "node", "-p", "process.env.SHOP_SECRET + ' ' + process.env.PORT + ' {url:web}'")
  same([passed.code, passed.out.trim()], [0, `common-secret-value ${apiOne} http://sh-001.localhost:${webOne}`], "vstack run gives them")
  same([vstack(one, "run", "--", "exit 7").code, vstack(one, "run", "--", "node", "-e", "process.exit(3)").code, vstack(one, "run").code], [7, 3, 2], "its exit code")
  console.log("ok   vstack env and vstack run")

  await start(exe, ["serve", "--port", String(port)], { cwd: dir, env })
  token = /"token":"([^"]+)"/.exec((await send(port, "GET", "/", seats.here)).text)[1]
  const found = (await good(get("/api/tasks/SH-002/env"), "the variables"))
  const hand = readFileSync(join(two, "apps/api/.env"), "utf8")
  assert(/^SHOP_SECRET=.*written-by-hand/m.test(hand) && /^MINE=kept/m.test(hand) && !/^PORT=3001/m.test(hand), "what was written by hand stays", hand)
  same([keyOf(found, "SHOP_SECRET").found, keyOf(found, "MINE").source, keyOf(found, "PORT").was, keyOf(found, "GREETING").found], ["kept", "worktree", "3001", "same"], "and is told")
  same((await good(post("/api/tasks/SH-002/env/seen", {}), "seen")).files.some((file) => file.found), false, "until it is seen")
  console.log("ok   a file written by hand is not lost")

  const offered = await good(get("/api/tasks/SH-001/try"), "the app")
  same([offered.state, offered.app.accepted, offered.app.prepare.map((step) => step.command), offered.app.parts.map((part) => part.name)], ["idle", false, ["npm install"], ["api", "web"]], "what is offered")
  same((await post("/api/tasks/SH-001/try/start", {})).json.code, "command_not_accepted", "nothing runs unread")
  chrome = await launch("chrome")
  const page = chrome && await tryIt("SH-001")
  if (page) {
    await shows(page, "Accept what this app runs")
    for (const words of ["npm install", "node --env-file-if-exists=.env src/index.js", "vite"]) await shows(page, words)
    same((await good(get("/api/tasks/SH-001/try"), "the app")).state, "idle", "looking starts nothing")
    await hit(page, "Accept and start")
    await shows(page, "Starting")
    await shows(page, "Running", 120_000)
    await shows(page, "the key is ")
    console.log("ok   on the page: accepts, starts and shows what it says")
  } else {
    console.log("--   no Chrome on this machine")
    await good(post("/api/tasks/SH-001/try/start", { accept: offered.app.fingerprint }), "a start")
  }
  same((await good(get("/api/tasks/SH-002/try"), "the other")).app.accepted, true, "the same commands are accepted for the other worktree")
  await good(post("/api/tasks/SH-002/try/start", {}), "a start")
  const [runOne, runTwo] = [await settled("SH-001"), await settled("SH-002")]
  const ports = [...runOne.parts, ...runTwo.parts].map((part) => part.port)
  same(new Set(ports).size, 4, "four ports")
  for (const [run, name, secret] of [[runOne, "sh-001", "common-secret-value"], [runTwo, "sh-002", "written-by-hand"]]) {
    const [api, web] = run.parts
    same(run.url, `http://${name}.localhost:${web.port}/`, "the address to open")
    same((await visit(web.url)).status, 200, "the page")
    const answer = (await visit(api.url)).json
    same([answer.origin, answer.secret, answer.greeting], [`http://${name}.localhost:${web.port}`, secret, "hello"], "the API")
  }
  console.log("ok   two worktrees at once, each with its page and its API")

  if (page) {
    const pages = []
    await change("SH-002", { file: "apps/api/.env", key: "GREETING", value: "second", scope: "worktree", action: "set" })
    await good(post("/api/tasks/SH-002/try/start", { restart: true }), "a restart")
    await settled("SH-002")
    for (const [run, greeting] of [[runOne, "hello"], [runTwo, "second"]]) {
      pages.push(await chrome.open(run.url, { context: pages[0]?.context, ready: `document.querySelector('h1')?.textContent === '${greeting}'` }))
    }
    same(await Promise.all(pages.map((own) => own.evaluate("document.cookie"))), ["session=hello", "session=second"], "the session of each one")
    console.log("ok   Chrome keeps a session for each worktree")

    // The first one is "Environments", in the menu.
    await press(page, "Environment", 1)
    assert(!(await seen(page, "hello")), "no value in view")
    await hit(page, "Edit GREETING")
    await until("its value", async () => (await good(get("/api/tasks/SH-001/env"), "the variables")) && page.evaluate("document.activeElement.value === 'hello'"))
    await page.key("a", { code: "KeyA", vk: 65, modifiers: 2, commands: ["selectAll"] })
    await page.call("Input.insertText", { text: "from the page" })
    await page.settle(200)
    await press(page, "Save")
    await shows(page, "Running with older values")
    same((await good(get("/api/tasks/SH-001/try"), "the app")).run.run, (await settled("SH-001")).run, "a change starts nothing again")
    await hit(page, "Restart")
    await until("the restart", async () => (await good(get("/api/tasks/SH-001/try"), "the app")).run.run !== runOne.run)
    await settled("SH-001")
    await shows(page, "Running")
    await until("no older values", async () => !(await seen(page, "Running with older values")))
    // Its tab goes behind the new one, where nothing is drawn: there is no frame to wait for.
    const open = await control(page, "Open the app")
    await page.click(open.x, open.y)
    const opened = await until("the app in a tab of its own", async () => (await chrome.send("Target.getTargets")).targetInfos.find((own) => own.type === "page" && own.browserContextId === page.context && own.url === runOne.url))
    await chrome.send("Target.closeTarget", { targetId: opened.targetId })
    await page.call("Page.bringToFront")
    same((await visit(runOne.parts[0].url)).json.greeting, "from the page", "the app has the value")
    await hit(page, "Use the shared value of GREETING")
    await hit(page, "Stop")
    await shows(page, "Try this branch")
    same(await isOpen(portOf(runOne.url)), false, "it stopped")
    const stopped = (await good(get("/api/tasks/SH-001/try"), "the app")).run.run
    await hit(page, "Start the app")
    await until("another start", async () => (await good(get("/api/tasks/SH-001/try"), "the app")).run.run !== stopped)
    await settled("SH-001")
    await shows(page, "Running")
    same(page.errors, [], "errors of the page")
    await chrome.close()
    chrome = null
    console.log("ok   on the page: changes a value, restarts, opens and stops")
  }

  const before = await good(get("/api/tasks/SH-001/env"), "the variables")
  same([keyOf(before, "GREETING").source, keyOf(before, "CORS_ORIGIN").template], ["common", "{url:web}"], "where they come from")
  await change("SH-001", { file: "apps/api/.env", key: "GREETING", value: "only here", scope: "worktree", action: "set" })
  assert(/^GREETING=["']?only here/m.test(readFileSync(join(one, "apps/api/.env"), "utf8")) && readFileSync(join(shop, "apps/api/.env"), "utf8") === COMMON, "a change for one")
  const stale = (await good(get("/api/tasks/SH-001/try"), "the app")).run
  same([stale.state, stale.outdated, stale.changedKeys], ["ready", true, ["GREETING"]], "it goes on, and says that it has to start again")
  await change("SH-001", { file: "apps/api/.env", key: "SHOP_SECRET", value: "another-secret-value", scope: "all", action: "set" })
  same(readFileSync(join(shop, "apps/api/.env"), "utf8"), COMMON.replace("common-secret-value", "another-secret-value"), "a change for all leaves the rest of the file")
  assert(readFileSync(join(one, "apps/api/.env"), "utf8").includes("another-secret-value") && !readFileSync(join(two, "apps/api/.env"), "utf8").includes("another-secret-value"), "and does not cover what one has of its own")
  same((await good(post("/api/tasks/SH-001/env/reveal", { file: "apps/api/.env", key: "SHOP_SECRET" }), "a value")).value, "another-secret-value", "one value, asked for")
  await change("SH-001", { file: "apps/api/.env", key: "GREETING", scope: "worktree", action: "reset" })
  assert(/^GREETING=["']?hello/m.test(readFileSync(join(one, "apps/api/.env"), "utf8")), "back to the common one")
  await change("SH-001", { file: "apps/api/.env", key: "SITE", value: "{url:web}/x", scope: "all", action: "set" })
  assert(readFileSync(join(two, "apps/api/.env"), "utf8").includes(`http://sh-002.localhost:${runTwo.parts[1].port}/x`), "a template for all", readFileSync(join(home, "projects/SH.yaml"), "utf8"))
  console.log("ok   a value for one, for all, and a template")

  put(one, { "apps/api/.env.example": "SHOP_SECRET=\nGREETING=\n# Who signs the mail\nMAIL_FROM=\n" })
  const lacking = await good(get("/api/tasks/SH-001/try"), "the app")
  same(lacking.app.missing.map((own) => [own.file, own.key, own.about]), [["apps/api/.env", "MAIL_FROM", "Who signs the mail"]], "a key nobody has")
  same((await post("/api/tasks/SH-001/try/start", { restart: true })).json.code, "env_missing", "is asked for before starting")
  same((await good(get("/api/tasks/SH-001/try"), "the app")).state, "ready", "and what was running still is")
  await change("SH-001", { file: "apps/api/.env", key: "MAIL_FROM", value: "shop@example.test", scope: "worktree", action: "set" })
  await good(post("/api/tasks/SH-001/try/start", { restart: true }), "a restart")
  const again = await settled("SH-001")
  same([again.outdated, (await visit(again.parts[0].url)).json.mail], [false, "shop@example.test"], "it starts with it")
  console.log("ok   a key without a value is asked for")

  const project = await good(get("/api/environments?project=SH"), "the worktrees")
  same(project.worktrees.map((own) => [own.name, own.main, own.state]), [["sh", true, "idle"], ["sh-001", false, "ready"], ["sh-002", false, "ready"]], "the worktrees")
  const how = await good(get("/api/environments/app?project=SH"), "how it starts")
  how.settings.parts = [...(how.settings.parts ?? []).filter((part) => part.name !== "web"), { name: "web", port: 4894 }]
  await good(post("/api/environments/app/save?project=SH", { settings: how.settings }), "a correction")
  const idTwo = project.worktrees[2].id
  same((await good(get("/api/tasks/SH-001/try"), "the app")).app.accepted, true, "the port asks for nothing to be read again")
  const given = await good(post("/api/environments/port?project=SH", { port: 4894, worktree: idTwo }), "a port")
  same([given.restarted, given.notRestarted, given.environments.fixedPorts.map((own) => own.holder)], [["SH-002"], [], [idTwo]], "the port goes to one")
  same([(await settled("SH-002")).url, (await good(get("/api/tasks/SH-001/try"), "the app")).run.url], ["http://localhost:4894/", runOne.url], "and the other uses its own")
  await good(post("/api/environments/port?project=SH", { port: 4894, worktree: null }), "a port back")
  await settled("SH-002")
  console.log("ok   a fixed port belongs to one worktree at a time")

  const written = readFileSync(join(home, "projects/SH.yaml"), "utf8")
  const { settings: card } = await good(get("/api/environments/app?project=SH"), "how it starts")
  const propose = (settings) => spawnSync(exe, ["try", "setup", "--propose", "-", "--json"], { cwd: one, env: { ...env, CLAUDECODE: "1" }, encoding: "utf8", input: JSON.stringify({ try: settings }) })
  const secret = propose({ database: { variable: "postgres://shop:a-loose-password@localhost/shop" } })
  assert(secret.status !== 0 && !`${secret.stdout}${secret.stderr}`.includes("a-loose-password"), "a secret is refused, and not repeated", secret.stderr)
  const proposing = { parts: [...card.parts, { name: "docs", kind: "web", folder: "apps/web", command: "node docs.mjs" }] }
  same(propose(proposing).status, 0, "an agent proposes")
  same(readFileSync(join(home, "projects/SH.yaml"), "utf8"), written, "and changes nothing")
  const waiting = (await good(get("/api/environments/app?project=SH"), "how it starts")).proposal
  same(waiting.by, "Claude", "it waits for the person")
  for (const what of ["accept", "discard", "correct"]) same(askedByAgent(`/api/environments/proposal/${what}?project=SH`, { seen: waiting.seen, settings: card }), [403, "only_the_person"], `an agent does not ${what} it`)
  same(askedByAgent("/api/tasks/SH-001/try/start", { accept: (await good(get("/api/tasks/SH-001/try"), "the app")).app.fingerprint }), [403, "only_the_person"], "nor accepts commands")
  same(askedByAgent("/api/environments/app/save?project=SH", { settings: proposing }), [403, "only_the_person"], "nor writes the card")
  same((await post("/api/environments/proposal/accept?project=SH", { seen: "another" })).json.code, "proposal_changed", "one that nobody has seen")
  same(readFileSync(join(home, "projects/SH.yaml"), "utf8"), written, "still nothing has changed")
  await good(post("/api/environments/proposal/discard?project=SH", { seen: waiting.seen }), "the person discards it")
  same([readFileSync(join(home, "projects/SH.yaml"), "utf8"), existsSync(join(home, "projects/SH.proposal.json"))], [written, false], "and nothing is left of it")
  console.log("ok   an agent proposes how it starts, and only the person decides")

  chrome = await launch("chrome")
  if (chrome) {
    const page = await chrome.open(`http://localhost:${port}/?project=SH&view=environments`, { width: 1440, height: 900, before: helpers })
    const shows = (words, ms = 20_000) => until(`"${words}" on the page`, () => seen(page, words), ms)
    const holder = async () => (await good(get("/api/environments?project=SH"), "the worktrees")).fixedPorts[0].holder
    await shows("Work on SH-001")
    await shows(`http://sh-001.localhost:${webOne}`)
    await press(page, "Give it", 1)
    await shows("No worktree has it now")
    await press(page, "Give it to SH-001")
    await until("the port of SH-001", async () => (await holder()) === project.worktrees[1].id, 60_000)
    same((await settled("SH-001")).url, "http://localhost:4894/", "the page gives the port")
    await shows("Has it")
    await press(page, "Has it")
    await shows("Take port 4894 from SH-001?")
    await press(page, "Take it")
    await until("the port back", async () => (await holder()) === null, 60_000)
    same((await settled("SH-001")).url, runOne.url, "and takes it back")
    await press(page, "How it starts")
    await shows("npm install")
    await shows("Changed by you")
    propose(proposing)
    await press(page, "Worktrees")
    await press(page, "How it starts")
    await shows("Claude proposes how this starts")
    await shows("node docs.mjs")
    await hit(page, "Accept the proposal")
    await until("the card to say so", () => readFileSync(join(home, "projects/SH.yaml"), "utf8").includes("node docs.mjs"), 20_000)
    await shows("Accepted by you")
    assert(!(await seen(page, "Claude proposes")), "it does not wait any more")
    await good(post("/api/environments/app/save?project=SH", { settings: card }), "the card as it was")
    await press(page, "Shared .env")
    await shows("SHOP_SECRET")
    assert(!(await seen(page, "another-secret")), "no value in sight")
    same(page.errors, [], "the page has no errors")
    await chrome.close()
    chrome = null
    console.log("ok   the page of the project gives the port and says how it starts")
  }

  mkdirSync(join(home, "serve"), { recursive: true })
  writeFileSync(join(home, "serve/server.json"), JSON.stringify({ port, pid: 0, version: "0.0.0" }))
  await good(post("/api/phone/on", {}), "the way in from the phone")
  const served = () => Object.keys(tailscale.serveConfig().Web ?? {}).map(portOfHost).filter((own) => own !== port).sort()
  const names = await good(get("/api/tasks/SH-001/env", "phone"), "the names on the phone")
  same([keyOf(names, "SHOP_SECRET").value, keyOf(names, "CORS_ORIGIN").template], ["••••••••", null], "without values")
  same((await post("/api/environments/proposal/accept?project=SH", { seen: "x" }, "phone")).json.code, "env_on_computer", "the phone does not accept a proposal")
  for (const [path, body] of [["env/change", { changes: [] }], ["env/reveal", { file: "apps/api/.env", key: "SHOP_SECRET" }]]) same((await post(`/api/tasks/SH-001/${path}`, body, "phone")).json.code, "env_on_computer", path)
  same((await get("/api/environments/shared?project=SH", "phone")).status, 403, "nor the common ones")
  const needs = await post("/api/tasks/SH-001/try/open", {}, "phone")
  same(needs.json.code, "restart_for_phone", "it runs with the addresses of the computer")
  await good(post("/api/tasks/SH-001/try/start", { restart: true }, "phone"), "a restart for the phone")
  const abroad = await until("the ports on the tailnet", async () => {
    const { run } = await good(get("/api/tasks/SH-001/try", "phone"), "the app")
    assert(!run.shareProblem, "sharing", run.shareProblem)
    return run.state === "ready" && run.sharedUrl && run
  }, 60_000)
  same(abroad.sharedUrl, `http://${TAILNET_HOST}:${webOne}/`, "the address on the phone")
  same(served(), [apiOne, webOne].sort(), "both parts are published")
  same((await visit(abroad.sharedUrl)).status, 200, "Vite takes that name")
  same((await visit(abroad.sharedUrl.replace(webOne, apiOne))).json.origin, `http://${TAILNET_HOST}:${webOne}`, "and the API knows it")
  put(one, { "apps/web/package.json": readFileSync(join(one, "apps/web/package.json"), "utf8").replace('"vite"', '"vite --open=false"') })
  same((await post("/api/tasks/SH-001/try/start", { restart: true }, "phone")).json.code, "accept_on_computer", "a new command is read on the computer")
  await good(post("/api/tasks/SH-001/try/stop", {}, "phone"), "a stop")
  await until("the ports to leave the tailnet", () => served().length === 0)
  assert(tailscale.calls().every((call) => !call.join(" ").includes("funnel")), "never Funnel")
  console.log("ok   the phone starts, opens and stops it, and sees no value")

  put(desk, { "window.ps1": WINDOW })
  git(desk, "init", "-q", "-b", "main")
  git(desk, "add", "-A")
  git(desk, "commit", "-qm", "A window")
  told(desk, "init", "--name", "Desk", "--prefix", "DK")
  put(home, { "projects/DK.yaml": "try:\n  parts:\n    - name: window\n      kind: desktop\n      command: powershell -NoProfile -ExecutionPolicy Bypass -File window.ps1\n" })
  const [place] = (await good(get("/api/environments?project=DK"), "the worktrees")).worktrees
  const window = `/api/worktrees/${place.id}/try`
  const shown = await good(get(window), "the window")
  same([shown.app.kind, shown.app.parts[0].url], ["desktop", null], "a window has no address")
  await good(post(`${window}/start`, { accept: shown.app.fingerprint }), "the window")
  await until("the window", async () => (await good(get(window), "the window")).run.state === "ready", 60_000)
  same((await good(post(`${window}/open`, {}), "the window in front")).kind, "desktop", "it comes forward")
  await good(post(`${window}/stop`, {}), "a stop")
  console.log("ok   a desktop app")

  await good(post("/api/tasks/SH-002/try/stop", {}), "a stop")
  await until("everything to end", () => {
    const list = execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.ProcessId -ne $PID } | ForEach-Object { $_.CommandLine }"], { encoding: "utf8" })
    return !list.split("\n").some((line) => line.includes(dir) && !line.includes("serve --port") && !line.includes("environments.mjs"))
  }, 30_000)
  same(await Promise.all(ports.map(isOpen)), [false, false, false, false], "no port is left")
  console.log("ok   stopping leaves nothing behind")

  const files = readdirSync(home, { recursive: true }).map((name) => join(home, name)).filter((name) => statSync(name).isFile())
  const values = ["common-secret-value", "another-secret-value", "written-by-hand"]
  const leaks = files.filter((name) => !name.replaceAll("\\", "/").includes("/environments/") && values.some((value) => readFileSync(name).includes(value)))
  same(leaks, [], "no value in the logs or the store")
  assert(files.some((name) => readFileSync(name).includes("the key is")), "the log of the API is there")
  assert(!values.some((value) => said.some((answer) => answer.includes(value))), "nor in an answer", said.find((answer) => values.some((value) => answer.includes(value)))?.slice(0, 300))
  // Git leaves behind the links npm makes for the packages of a workspace.
  rmSync(two, { recursive: true, force: true })
  git(shop, "worktree", "prune")
  const after = await good(get("/api/environments?project=SH"), "the worktrees")
  const index = JSON.parse(readFileSync(join(home, "environments/index.json"), "utf8"))
  same([after.worktrees.length, JSON.stringify(index).includes("sh-002")], [2, false], "a worktree that is gone gives its ports back")
  console.log("ok   no value gets out, and a removed worktree leaves its ports")
} catch (error) {
  console.log(`FAIL ${error.stack.split("\n").slice(0, 6).join("\n")}`)
  process.exitCode = 1
} finally {
  await chrome?.close()
  if (process.exitCode && option("--keep")) console.log(dir)
  for (const run of (() => { try { return told(dir, "try", "status").runs } catch { return [] } })()) {
    if (["preparing", "starting", "ready"].includes(run.state) && /^[A-Z]/.test(run.task)) vstack(dir, "try", "stop", run.task)
  }
  await stopAll()
  if (!(process.exitCode && option("--keep"))) {
    for (const folder of [dir, tailscale.dir]) {
      for (let i = 0; i < 40 && existsSync(folder); i++) {
        try { rmSync(folder, { recursive: true, force: true }) } catch { await sleep(250) }
      }
      if (existsSync(folder)) console.log(`left: ${folder}`)
    }
  }
}

function portOfHost(name) { return Number(name.split(":").pop()) }
