// node --no-warnings src/web/check/phone.mjs VSTACK_EXE : the way in from the phone against the real program, with a fake Tailscale, a home and
// a port of its own. A request from the phone is one with the tailnet's name and the login that Tailscale adds.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fakeTailscale, GUEST_LOGIN, OWNER_LOGIN, statusJson, TAILNET_HOST } from "./fake-tailscale.ts"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, until } from "./browser.mjs"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2])
const dir = mkdtempSync(join(tmpdir(), "vstack-phone-")), tailscale = fakeTailscale()
const home = join(dir, "home")
for (const name of ["home", "local", "pi", "startup"]) mkdirSync(join(dir, name))
const env = {
  ...process.env, ...tailscale.env, VSTACK_HOME: home, VSTACK_STARTUP_DIR: join(dir, "startup"), VSTACK_TAILSCALE_RETRY_MS: "1000", LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "nobody.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"), VSTACK_DOCKER_CLI: join(dir, "no-docker.exe"),
}
const port = await new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port: free } = probe.address()
    probe.close(() => done(free))
  })
})
const local = `localhost:${port}`, far = `${TAILNET_HOST}:${port}`
const ask = (method, path, headers = {}, body = "") => new Promise((done, failed) => {
  const sent = request({ host: "127.0.0.1", port, method, path, headers: { host: local, ...headers } }, (response) => {
    const chunks = []
    response.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
      const text = Buffer.concat(chunks).toString()
      done({ status: response.statusCode, type: response.headers["content-type"], text, json: /json/.test(response.headers["content-type"]) ? JSON.parse(text) : null })
    })
  })
  sent.on("error", failed).end(body)
})
const phone = (login = OWNER_LOGIN) => ({ host: far, "tailscale-user-login": login })
const shortcut = join(dir, "startup", "VeinStack.lnk")
const vstack = (...args) => execFileSync(exe, [...args, "--json"], { env, cwd: dir, encoding: "utf8" })

try {
  await start(exe, ["serve", "--port", String(port)], { cwd: dir, env })
  const token = /"token":"([^"]+)"/.exec((await ask("GET", "/")).text)[1]
  const press = (path, headers = {}) => ask("POST", path, { origin: `http://${headers.host ?? local}`, "x-vstack-board-token": token, ...headers })
  const url = `http://${far}/`
  // Only a server in the background writes down its port, which is the one that private access follows.
  mkdirSync(join(home, "serve"), { recursive: true })
  writeFileSync(join(home, "serve/server.json"), JSON.stringify({ port, pid: 0, version: "0.0.0" }))

  const causes = {
    tailscale_not_running: { daemon: "down" }, tailscale_turned_off: { status: statusJson("Stopped") }, tailscale_signed_out: { status: statusJson("NeedsLogin") },
    tailscale_needs_approval: { status: statusJson("NeedsMachineAuth") }, tailscale_tagged: { status: statusJson("Running", ["tag:server"]) },
    port_on_funnel: { serve: { AllowFunnel: { [far]: true } } }, port_served_by_tailscale: { serve: { TCP: { [port]: { TCPForward: "127.0.0.1:22" } } } },
  }
  for (const [code, state] of Object.entries(causes)) {
    tailscale.set(state)
    const before = JSON.stringify(tailscale.serveConfig())
    const looked = (await ask("GET", "/api/phone")).json, pressed = (await press("/api/phone/on")).json
    same([looked.state, looked.trouble?.code, pressed.state, pressed.url, pressed.trouble?.code], ["off", code, "off", null, code], code)
    same(JSON.stringify(tailscale.serveConfig()), before, `${code}: what Tailscale serves`)
  }
  tailscale.set({ refusal: "not allowed" })
  same((await press("/api/phone/on")).json.trouble.code, "tailscale_failed", "a change that Tailscale refuses")
  same(JSON.parse(vstack("serve", "--private", "status")).private, false, "it stays off")
  tailscale.set({})
  console.log("ok   each cause has its name, and changes nothing")

  same((await ask("GET", "/api/phone")).json, { state: "off", url: null, port, trouble: null }, "ready to turn on")
  same((await ask("GET", "/", phone())).status, 403, "the phone before")
  const browser = await launch("chrome", [`--host-resolver-rules=MAP ${TAILNET_HOST} 127.0.0.1`])
  try {
    const page = await browser.open(`http://${local}/`)
    const has = (name) => page.evaluate(`document.querySelector('[aria-label=${JSON.stringify(name)}]') !== null`)
    const press = async (name) => {
      await until(`"${name}"`, () => has(name))
      const [x, y] = await page.evaluate(`(({ left, top, width, height }) => [left + width / 2, top + height / 2])(document.querySelector('[aria-label=${JSON.stringify(name)}]').getBoundingClientRect())`)
      await page.click(x, y)
      await page.settle(200)
    }
    await press("Phone access")
    await press("Turn on")
    await until("the page to say that it is on", () => has("Copy address"))
    same(Object.keys(tailscale.serveConfig().Web), [far], "what the page turned on")
    await page.call("Network.enable")
    await page.call("Network.setExtraHTTPHeaders", { headers: { "Tailscale-User-Login": OWNER_LOGIN } })
    await page.call("Page.navigate", { url })
    await until("the page on the phone", async () => (await page.evaluate("location.host")) === far && (await has("Appearance")))
    await page.settle(1500)
    assert(!(await has("Phone access")) && !(await has("Phone access, on")), "the phone is not offered it")
    await page.call("Network.setExtraHTTPHeaders", { headers: {} })
    await page.call("Page.navigate", { url: `http://${local}/` })
    await press("Phone access, on")
    await press("Turn off")
    await until("the page to say that it is off", () => has("Turn on"))
    same(tailscale.serveConfig().Web, {}, "what the page turned off")
    same(page.errors, [], "errors of the page")
  } finally { await browser.close() }
  console.log("ok   the page turns it on and off, and the phone opens it")

  same((await press("/api/phone/on")).json, { state: "on", url, port, trouble: null }, "turned on")
  same((await ask("GET", "/api/phone")).json, { state: "on", url, port, trouble: null }, "and it is")
  same(JSON.parse(vstack("serve", "--private", "status")).url, url, "the terminal agrees")
  same(Object.keys(tailscale.serveConfig().Web), [far], "what Tailscale serves")
  assert(existsSync(shortcut), "it starts with Windows")
  console.log("ok   turns on")

  const page = await ask("GET", "/", phone())
  assert(page.status === 200 && page.text.includes("apple-touch-icon"), "the page on the phone", page.status)
  for (const [path, type] of [["/manifest.json", "application/json"], ["/icons/logo-full-180.png", "image/png"], ["/icons/logo-512.png", "image/png"]]) {
    const file = await ask("GET", path, phone())
    assert(file.status === 200 && file.type.startsWith(type), path, [file.status, file.type])
  }
  same((await ask("GET", "/api/board", phone())).status, 200, "the board on the phone")
  same((await ask("GET", "/", phone(GUEST_LOGIN))).status, 403, "another person of the tailnet")
  for (const own of [await ask("GET", "/api/phone", phone()), await press("/api/phone/off", phone()), await press("/api/phone/on", phone())]) same([own.status, own.json.code], [403, "only_here"], "the phone decides nothing")
  same((await press("/api/phone/off", { "x-vstack-board-token": "another" })).status, 403, "nor does another page of this machine")
  console.log("ok   the phone comes in, and only reads and reviews")

  const set = (path, body, headers = {}) => ask("POST", path, { origin: `http://${far}`, "x-vstack-board-token": token, "content-type": "application/json", ...phone(), ...headers }, JSON.stringify(body))
  const every = { project: null, reviews: "whole" }
  same((await set("/api/reviews/change", every)).json, { project: null, own: null, everyProject: "whole" }, "when changes are reviewed")
  same((await ask("GET", "/api/reviews")).json.everyProject, "whole", "and the computer reads it")
  same((await set("/api/models/keep", { provider: "codex", keep: 15 })).status, 200, "what is kept of a subscription")
  same((await ask("GET", "/api/models", phone())).json, { providers: [] }, "no models without T3 Code")
  for (const wrong of [{ origin: "http://elsewhere.example" }, { "x-vstack-board-token": "another" }]) same((await set("/api/reviews/change", { ...every, reviews: "task" }, wrong)).status, 403, "another page changes nothing")
  same((await ask("GET", "/api/reviews")).json.everyProject, "whole", "it stays as the phone left it")
  console.log("ok   the phone changes how agents work, and no other page does")

  tailscale.set({ status: statusJson("NeedsLogin"), serve: tailscale.serveConfig() })
  const out = (await ask("GET", "/api/phone")).json
  same([out.state, out.url, out.trouble.code], ["stopped", url, "tailscale_signed_out"], "signed out later")
  tailscale.set({ serve: {} })
  same((await ask("GET", "/api/phone")).json.trouble.code, "not_published", "an entry somebody removed")
  same((await press("/api/phone/on")).json.state, "on", "turning it on again repairs it")
  console.log("ok   says what broke later, and repairs it")

  same((await press("/api/phone/off")).json, { state: "off", url: null, port, trouble: null }, "turned off")
  same([tailscale.serveConfig().Web, (await ask("GET", "/", phone())).status, (await ask("GET", "/api/health")).status], [{}, 403, 200], "no entry, no phone, and the server goes on")
  assert(!existsSync(shortcut), "nor does it start with Windows")
  console.log("ok   turns off, and the server goes on")

  same((await press("/api/phone/on")).json.state, "on", "turned on before the computer restarts")
  await stopAll()
  tailscale.set({ status: statusJson("NoState"), serve: tailscale.serveConfig() })
  spawn("cmd.exe", ["/d", "/c", "start", "", shortcut], { env, cwd: dir, stdio: "ignore", windowsHide: true })
  const health = () => ask("GET", "/api/health").then(({ json }) => json, () => null)
  await until("the shortcut to start the board", async () => (await health())?.background === true, 30_000)
  await until("the page to say what it waits for", async () => (await ask("GET", "/api/phone")).json.state === "retrying", 10_000)
  same((await ask("GET", "/api/phone")).json.trouble.code, "tailscale_not_ready", "why it waits")
  tailscale.set({ serve: tailscale.serveConfig() })
  await until("the phone to come in", async () => (await ask("GET", "/api/phone")).json.state === "on" && (await ask("GET", "/", phone())).status === 200, 15_000)
  console.log("ok   comes back by itself after a restart, though Tailscale starts later")
} catch (error) {
  console.log(`FAIL ${error.message}`)
  process.exitCode = 1
} finally {
  try { vstack("serve", "stop") } catch {}
  stopAll()
  for (const folder of [dir, tailscale.dir]) {
    await until("the server to leave its folder", () => {
      try {
        rmSync(folder, { recursive: true, force: true })
        return true
      } catch {
        return false
      }
    }, 8000)
  }
}
