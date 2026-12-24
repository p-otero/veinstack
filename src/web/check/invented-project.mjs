/** The environments of an invented project: six worktrees, a web and an API, their shared `.env` files, and what a change does to each. */
const DEFAULTS = [
  { name: "api", kind: "api", folder: "apps/api", command: "bun run dev", portArguments: "", portVariable: "PORT", fixedPort: null, path: "/", ready: null, source: "apps/api/package.json", corrected: false },
  { name: "web", kind: "web", folder: "apps/web", command: "bun run dev", portArguments: "--port {port} --strictPort", portVariable: "PORT", fixedPort: null, path: "/", ready: null, source: "apps/web/package.json", corrected: false },
]
const INSTALL = { command: "bun install", folder: ".", source: "bun.lock" }
const COVERED = "••••••••"

const run = (task, state, startedAt) => ({
  task, run: `${task}-1`, app: "Tidewater", kind: "web", state, worktree: "", url: null, sharedUrl: null, shareProblem: null, forPhone: false, outdated: false, changedKeys: [],
  startedAt, readyAt: state === "ready" ? startedAt : null, endedAt: state === "failed" ? startedAt : null, reason: null, tail: [], parts: [],
})

export const inventProject = (server, { phone = false, parts = DEFAULTS, install = INSTALL, settings = { prepare: [{ command: "bun run db:migrate", folder: "apps/api" }], parts: [{ name: "web", port: 3000 }] } } = {}) => {
  const tree = (id, task, title, branch, port, more = {}) => ({ id, key: task ?? id, name: (task ?? branch.replace("/", "-")).toLowerCase(), worktree: `C:/work/${id}`, branch, task, title, main: false, state: "idle", run: null, port, fixed: [], ...more })
  const today = new Date()
  const at = (hours, minutes) => Math.min(new Date(today).setHours(hours, minutes, 0, 0), Date.now() - 60_000)
  const own = {
    settings, accepted: true, holder: "t6", changes: [],
    trees: [
      tree("t0", null, null, "main", 4300, { main: true, name: "tidewater" }),
      tree("t5", "TDW-005", "Harbour map with berth layers", "feat/harbour-map-layers", 4310, { state: "ready", run: run("TDW-005", "ready", at(15, 12)) }),
      tree("t6", "TDW-006", "Hold a berth for late arrivals", "feat/late-arrivals", 4320, { state: "ready", run: run("TDW-006", "ready", at(14, 40)) }),
      tree("t7", "TDW-007", "Waiting list for full weekends", "feat/waiting-list", 4330),
      tree("t9", "TDW-009", "Sign in with a harbour card", "feat/harbour-card", 4350, { state: "failed", run: run("TDW-009", "failed", at(11, 5)) }),
      tree("t1", null, null, "fix/tide-table", 4360),
    ],
    shared: [
      { path: "apps/web/.env", state: "main", keys: [
        { key: "VITE_API_URL", value: "{url:api}", set: true, template: "{url:api}", own: [] }, { key: "VITE_HARBOUR_NAME", value: COVERED, set: true, own: [] },
        { key: "MAP_KEY", value: "", set: false, own: ["TDW-005"] }, { key: "PORT", value: "{port:web}", set: true, template: "{port:web}", own: [] },
      ] },
      { path: "apps/api/.env", state: "main", keys: [
        { key: "PORT", value: "{port:api}", set: true, template: "{port:api}", own: [] }, { key: "CORS_ORIGIN", value: "{url:web}", set: true, template: "{url:web}", own: [] },
        { key: "DATABASE_URL", value: COVERED, set: true, own: ["TDW-005", "TDW-007"] }, { key: "SESSION_SECRET", value: COVERED, set: true, own: [] },
        { key: "SMTP_URL", value: COVERED, set: true, own: [] }, { key: "LOG_LEVEL", value: COVERED, set: true, own: ["TDW-009"] },
      ] },
    ],
  }
  const setup = () => {
    const out = parts.map((part) => ({ ...part })), told = own.settings
    for (const wanted of told.parts ?? []) {
      let at = out.findIndex((part) => part.name === wanted.name)
      if (at < 0 && wanted.folder) at = out.findIndex((part) => part.folder === wanted.folder)
      if (wanted.skip) { if (at >= 0) out.splice(at, 1); continue }
      const old = out[at] ?? { kind: "web", folder: ".", portArguments: "", portVariable: "PORT", fixedPort: null, path: "/", ready: null, source: null }
      const next = { ...old, name: wanted.name, kind: wanted.kind ?? old.kind, command: wanted.command ?? old.command, folder: wanted.command ? wanted.folder ?? old.folder : old.folder, fixedPort: wanted.port ?? null, corrected: old.source !== null }
      if (wanted.portEnv) Object.assign(next, { portVariable: wanted.portEnv, portArguments: "" })
      out.splice(at < 0 ? out.length : at, 1, next)
    }
    const rank = (part) => { const at = (told.order ?? []).indexOf(part.name); return at < 0 ? 100 + ["api", "web", "desktop"].indexOf(part.kind) : at }
    out.sort((a, b) => rank(a) - rank(b))
    let prepare = told.install === false || !install ? [] : [install]
    for (const wanted of told.prepare ?? []) {
      const step = { command: wanted.command, folder: wanted.folder ?? ".", source: null }, there = prepare.find((one) => one.command === step.command && one.folder === step.folder)
      prepare = [...prepare.filter((one) => one !== there), there ?? step]
    }
    return { project: "TDW", settings: told, prepare: out.length ? prepare : [], parts: out, problem: null }
  }
  const environments = () => {
    const web = setup().parts.find((part) => part.fixedPort)
    if (!web) own.holder = null
    return {
      project: "TDW", fixedPorts: web ? [{ port: web.fixedPort, part: web.name, holder: own.holder, holderProject: null }] : [],
      worktrees: own.trees.map(({ port, ...one }) => {
        const mine = web && own.holder === one.id, ownUrl = `http://${one.name}.localhost:${port}/`
        return { ...one, ownUrl, url: mine ? `http://localhost:${web.fixedPort}/` : ownUrl, fixed: mine ? [web.fixedPort] : [] }
      }),
    }
  }
  const refused = [403, { error: "the variables are seen on the computer", code: "env_on_computer" }]
  const body = async (request) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    return JSON.parse(Buffer.concat(chunks).toString() || "{}")
  }
  const rules = server.rules
  rules["/api/environments"] = () => [200, environments()]
  rules["/api/environments/app"] = () => [200, setup()]
  rules["/api/environments/shared"] = () => phone ? refused : [200, { id: "t0", files: own.shared }]
  rules["/api/worktrees/t0/env"] = () => [200, {
    id: "t0", name: "tidewater", main: true, addresses: [], missing: [],
    files: own.shared.map(({ path, keys }) => ({ path, state: "main", found: false, without: [], keys: keys.filter((one) => one.set).map((one) => ({ key: one.key, value: COVERED, source: "common", shared: true, template: one.template ?? null })) })),
  }]
  rules["/api/environments/app/save"] = async (request) => { own.settings = (await body(request)).settings; return [200, setup()] }
  rules["/api/environments/port"] = async (request) => {
    const { worktree } = await body(request), moved = [own.holder, worktree].map((id) => own.trees.find((one) => one.id === id)).filter((one) => one?.state === "ready")
    own.holder = worktree
    return [200, { restarted: moved.map((one) => one.key), notRestarted: [], environments: environments() }]
  }
  rules["/api/try"] = () => [200, { runs: own.trees.flatMap((one) => one.run ?? []) }]
  rules["/api/worktrees/t0/env/reveal"] = async (request) => [200, { value: `the-${(await body(request)).key.toLowerCase()}` }]
  rules["/api/worktrees/t0/env/change"] = async (request) => {
    const { changes } = await body(request), [{ file, key, value }] = changes, { keys } = own.shared.find((one) => one.path === file)
    const known = keys.find((one) => one.key === key) ?? keys[keys.push({ key, own: [] }) - 1], template = /\{.+\}/.test(value) ? value : undefined
    own.changes.push(...changes)
    Object.assign(known, { set: true, value: template ?? COVERED, template })
    return [200, { behind: [], environment: {} }]
  }
  for (const one of own.trees) {
    const api = one.task ? `/api/tasks/${one.task}/try` : `/api/worktrees/${one.id}/try`
    const command = (part) => ({ part: null, folder: part.folder, command: part.command, scripts: part.name ? [{ name: "dev", text: part.name === "web" ? "vite" : "bun --watch src/index.ts" }] : [] })
    const view = () => ({ task: one.key, state: one.state, worktree: one.worktree, name: one.name, problem: null, run: one.run, mayStart: true, mayAccept: true, app: { name: "Tidewater", kind: "web", fingerprint: "f1", accepted: own.accepted, acceptedBefore: null, prepare: setup().prepare.map(command), parts: setup().parts.map(command), missing: [], phoneProblem: null } })
    rules[api] = () => [200, view()]
    rules[`${api}/start`] = async (request) => {
      if ((await body(request)).accept === "f1") own.accepted = true
      if (!own.accepted) return [409, { error: "nobody has accepted these commands", code: "command_not_accepted" }]
      Object.assign(one, { state: "starting", run: run(one.key, "starting", Date.now()) })
      setTimeout(() => Object.assign(one, { state: "ready", run: run(one.key, "ready", Date.now()) }), 1200)
      return [200, view()]
    }
    rules[`${api}/stop`] = () => { Object.assign(one, { state: "stopped", run: run(one.key, "stopped", Date.now()) }); return [200, view()] }
  }
  return own
}
