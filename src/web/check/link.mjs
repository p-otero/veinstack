// node src/web/check/link.mjs VSTACK_EXE [--shots FOLDER] : the link of a task with the real program, in an invented project with a home of
// its own. It is what `vstack task show` and the MCP server give, followed in a browser: the window shows the task and the tab closes itself,
// and with a window that does not answer the browser says so and leads to the web board. The window is this process, which does what a window
// does. `--window` lets the link start the real one instead, for a few seconds, and leaves its picture with the others.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, sleep, until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, helpers, option, same } from "./person.mjs"

const exe = resolve(process.argv[2]), shots = option("--shots")
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-link-"))), app = join(dir, "tide"), home = join(dir, "home")
for (const folder of [app, home]) mkdirSync(folder)
const port = await freePort()
writeFileSync(join(home, "config.yaml"), "serve:\n  autoStart: false\n")
const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "t3.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1" }
const vstack = (...args) => execFileSync(exe, args, { cwd: app, env, encoding: "utf8" })
const git = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd: app, stdio: "ignore" })
writeFileSync(join(app, "tide.txt"), "low\n")
git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "low tide")
vstack("init", "--name", "tide", "--prefix", "TD")
for (const title of ["The quay shows the hour of the next high tide", "Boats keep their place"]) vstack("task", "add", "--title", title, "--goal", "A person sees it from the quay", "--acceptance", "The hour is right", "--ui")

/** Asks the MCP server for a command, as an agent does. */
const byMcp = (...words) => {
  const said = [["initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } }], ["notifications/initialized"], ["tools/call", { name: "run", arguments: { commands: [words] } }]]
  const input = said.map(([method, params], at) => JSON.stringify({ jsonrpc: "2.0", ...(at === 1 ? {} : { id: at }), method, params })).join("\n")
  const { stdout } = spawnSync(exe, ["mcp"], { cwd: app, env, encoding: "utf8", input: `${input}\n` })
  return stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line)).find(({ id }) => id === 2).result.content[0].text
}

const USER32 = `Add-Type -Name W -Namespace C -MemberDefinition '[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr w, IntPtr dc, uint how); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w, int[] r); [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(long at); [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w, uint how); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr w, out int pid); [DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtrW(IntPtr w, int which); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr w); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr w, int how);'`
const minimize = (pid) => execFileSync("powershell", ["-NoProfile", "-Command", `${USER32}; $w = (Get-Process -Id ${pid}).MainWindowHandle; [void][C.W]::ShowWindow($w, 6); [C.W]::IsIconic($w)`], { encoding: "utf8" }).trim()
/** Leaves a picture of the window of a process and says whether it is the one that is seen at its middle. Windows draws it whatever is over it. */
const pictureOfWindow = (pid, file) => execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Drawing; ${USER32}; [void][C.W]::SetProcessDPIAware(); $w = (Get-Process -Id ${pid}).MainWindowHandle; $r = New-Object int[] 4; [void][C.W]::GetWindowRect($w, $r); $b = New-Object Drawing.Bitmap ($r[2] - $r[0]), ($r[3] - $r[1]); $g = [Drawing.Graphics]::FromImage($b); $dc = $g.GetHdc(); [void][C.W]::PrintWindow($w, $dc, 3); $g.ReleaseHdc($dc); $b.Save('${file}'); $at = [long]([int](($r[0] + $r[2]) / 2)) -bor ([long]([int](($r[1] + $r[3]) / 2)) -shl 32); if ([C.W]::IsIconic($w)) { "minimized" } elseif ([C.W]::GetAncestor([C.W]::WindowFromPoint($at), 2) -eq $w) { "over the others" } else { $o = [C.W]::GetAncestor([C.W]::WindowFromPoint($at), 2); $by = 0; [void][C.W]::GetWindowThreadProcessId($o, [ref]$by); "under $((Get-Process -Id $by).ProcessName), topmost: $(([C.W]::GetWindowLongPtrW($o, -20).ToInt64() -band 8) -ne 0), at $($r -join ' ')" }`], { encoding: "utf8" }).trim()

let browser, cover, windowPid = 0
const say = (words) => console.log(`ok   ${words}`)
try {
  // The link carries the port that this home's server had last, so it holds from one day to the next.
  mkdirSync(join(home, "serve"))
  writeFileSync(join(home, "serve/server.json"), JSON.stringify({ port, pid: 1, version: "0.0.0" }))
  const link = /^link: (\S+)/m.exec(vstack("task", "show", "TD-001"))?.[1]
  same(link, `http://localhost:${port}/open/TD-001/review`, "the link of the task")
  same(/^link: (\S+)/m.exec(byMcp("task", "show", "TD-001"))?.[1], link, "the link that the MCP server gives")
  same(JSON.parse(vstack("task", "show", "TD-001", "--json")).link, link, "the link for a program")
  say("vstack task show and the MCP server give the link")

  await start(exe, ["serve", "--port", String(port)], { cwd: home, env })
  browser = await launch("chrome")
  const follow = (address, options = {}) => browser.open(address, { before: helpers, ready: "document.readyState === 'complete'", media: { "prefers-color-scheme": "dark" }, ...options })
  const picture = async (page, name) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.settle(500); await page.shot(join(shots, `${name}.png`)) } }
  const tabIs = (page, tab) => until(`TD-001 on ${tab}`, () => page.evaluate(`new URLSearchParams(location.search).get('task') === 'TD-001' && (new URLSearchParams(location.search).get('tab') ?? 'review') === '${tab}' && document.querySelector('button[aria-label^="Back to"]') !== null`), 9000)

  const phone = { width: 390, height: 844, scale: 2, touch: true }
  // Keeps the page that would close itself, to look at it.
  const STAYS = "window.close = () => { window.closes = true };"
  const real = process.argv.includes("--window")
  const asked = []
  let answers = false
  const listener = setInterval(() => {
    const file = join(home, "window", `${process.pid}.ask`)
    if (!answers || !existsSync(file)) return
    asked.push(JSON.parse(readFileSync(file, "utf8")))
    rmSync(file)
  }, 20)
  const heading = (page) => page.evaluate("document.querySelector('h1')?.textContent")

  if (!real) {
    const born = Number(execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).StartTime.ToFileTimeUtc()`], { encoding: "utf8" })) / 10_000
    mkdirSync(join(home, "window"), { recursive: true })
    writeFileSync(join(home, "window", `${process.pid}.json`), JSON.stringify({ who: { pid: process.pid, at: Math.floor(born) }, window: 0 }))
    for (const tab of ["review", "try", "changes", "details"]) {
      const page = await follow(link.replace("review", tab), { before: `${helpers};${STAYS}`, ...(tab === "review" ? {} : phone) })
      same(await heading(page), "The VeinStack window did not open", "what the browser says of a window that does not answer")
      same(await page.evaluate("window.closes === true"), false, "the page closes itself")
      if (tab === "review" || tab === "try") {
        await picture(page, `failed-${tab === "review" ? "desktop" : "phone"}-dark`)
        await page.media({ "prefers-color-scheme": "light" })
        await picture(page, `failed-${tab === "review" ? "desktop" : "phone"}-light`)
      }
      await page.evaluate("document.querySelector('a').click()")
      await tabIs(page, tab)
      same(page.errors, [], "errors")
      await page.close()
    }
    say("a window that does not answer: the browser says so and leads to the web board, at each tab")
    const other = await fetch(link, { redirect: "manual" })
    same([other.status, other.headers.get("location")], [302, "/?project=TD&task=TD-001"], "what somebody who is not at this browser gets")
    say("a phone or an agent goes to the web board and moves no window")
  }

  answers = true
  if (real) {
    // Two presses at once: the second one finds the window of the first.
    const began = Date.now()
    const pages = await Promise.all([follow(link, { before: `${helpers};${STAYS}` }), follow(link.replace("review", "changes"), { before: `${helpers};${STAYS}` })])
    for (const page of pages) {
      same(await heading(page), "TD-001 is open in the VeinStack window", "what the browser says")
      await page.close()
    }
    const open = readdirSync(join(home, "window")).filter((name) => name.endsWith(".json"))
    same(open.length, 1, "how many windows two presses open")
    windowPid = parseInt(open[0])
    say(`the link starts the window, once, in ${Date.now() - began} ms`)
    await sleep(1500)
    same(minimize(windowPid), "True", "the window minimized")
    cover = spawn("powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.WindowState = 'Maximized'; $f.Add_Shown({ [Console]::WriteLine('shown') }); [void]$f.ShowDialog()"], { stdio: ["ignore", "pipe", "ignore"] })
    await new Promise((shown) => cover.stdout.once("data", shown))
  }
  for (const [name, options] of [["desktop", {}], ["phone", phone]]) {
    const began = Date.now(), page = await follow(link.replace("review", "changes"), { before: `${helpers};${STAYS}`, ...options })
    same(await heading(page), "TD-001 is open in the VeinStack window", "what the browser says")
    console.log(`     answered in ${Date.now() - began} ms`)
    same(await page.evaluate("window.closes === true"), true, "the page closes itself")
    await picture(page, `window-${name}-dark`)
    await page.media({ "prefers-color-scheme": "light" })
    await picture(page, `window-${name}-light`)
    same(page.errors, [], "errors")
    if (name === "phone") {
      await page.evaluate("document.querySelector('a').click()")
      await tabIs(page, "changes")
    }
    await page.close()
  }
  const { targetId } = await browser.send("Target.createTarget", { url: link.replace("review", "changes") })
  await until("the tab to close itself", async () => !(await browser.send("Target.getTargets")).targetInfos.some((own) => own.targetId === targetId), 8000)
  clearInterval(listener)
  if (!real) same(asked, Array(3).fill({ task: "TD-001", tab: "changes" }), "what the window was asked")
  say(real ? "the real window took the link" : "the window shows the task and the tab closes itself")
  if (real) {
    await sleep(1500)
    same(pictureOfWindow(windowPid, resolve(shots ?? dir, "real-window.png")), "over the others", "where the window is, which was minimized")
    spawnSync("taskkill", ["/PID", String(windowPid)], { stdio: "ignore" })
    await until("the window to close and take its record away", () => readdirSync(join(home, "window")).length === 0, 8000)
    windowPid = 0
    say("a window that closes leaves nothing behind")
  }
} catch (error) {
  console.log(`FAIL ${error.message}`)
  process.exitCode = 1
} finally {
  if (windowPid) spawnSync("taskkill", ["/PID", String(windowPid), "/F"], { stdio: "ignore" })
  cover?.kill()
  await browser?.close()
  stopAll()
  await sleep(300)
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* A program that still ends keeps its folder. */ }
}
