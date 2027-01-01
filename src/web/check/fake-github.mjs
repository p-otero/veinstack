// An invented GitHub for the program: `node fake-github.mjs FOLDER …` answers as `gh` does, from `FOLDER/github.json` and the bare
// repositories it names, and keeps every question with its account in `FOLDER/github.log`. It reaches no network.
import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [folder, ...args] = process.argv.slice(2), file = join(folder, "github.json")
const who = (process.env.GH_TOKEN ?? "").replace("token-of-", "")
appendFileSync(join(folder, "github.log"), `${who || "-"}: ${args.join(" ")}\n`)
const state = JSON.parse(readFileSync(file, "utf8"))
const say = (value) => { process.stdout.write(typeof value === "string" ? value : JSON.stringify(value)); process.exit(0) }
const no = (why) => { process.stderr.write(`${why}\n`); process.exit(1) }
const after = (...names) => { const at = args.findIndex((word) => names.includes(word)); return at < 0 ? undefined : args[at + 1] }
const save = () => writeFileSync(file, JSON.stringify(state, null, 1))

if (args[0] === "auth" && args[1] === "status") say({ hosts: { "github.com": state.accounts.map((login, i) => ({ login, active: i === 0, state: "success" })) } })
if (args[0] === "auth" && args[1] === "token") state.accounts.includes(after("--user")) ? say(`token-of-${after("--user")}\n`) : no("no oauth token found")
if (state.down) no("error connecting to api.github.com")

const name = args[0] === "repo" ? args[2] : after("-R"), repository = state.repositories[name]
if (!repository) no(`GraphQL: Could not resolve to a Repository with the name '${name}'.`)
const git = (...words) => execFileSync("git", words, { cwd: repository.bare, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
const tip = (branch) => { try { return git("rev-parse", `refs/heads/${branch}`) } catch { return "" } }
const holds = (whole, part) => { try { git("merge-base", "--is-ancestor", part, whole); return true } catch { return false } }
const seen = (pull) => ({
  number: pull.number, url: `https://github.com/${name}/pull/${pull.number}`, state: pull.state, isDraft: pull.draft ?? false, baseRefName: pull.base, headRefName: pull.branch,
  headRefOid: pull.sha ?? tip(pull.branch), isCrossRepository: false, reviewDecision: pull.review ?? "", mergeable: "MERGEABLE", mergeStateStatus: "CLEAN",
  statusCheckRollup: (pull.checks ?? repository.checks ?? []).map(([check, how]) => ({ __typename: "CheckRun", name: check, workflowName: "", status: how ? "COMPLETED" : "IN_PROGRESS", conclusion: how ?? "", startedAt: "2026-01-02T00:00:00Z" })),
})
// As the real one does, a PR whose commits got to its branch another way is merged.
for (const pull of repository.pulls) if (pull.state === "OPEN" && tip(pull.branch) && holds(`refs/heads/${pull.base}`, tip(pull.branch))) { pull.state = "MERGED"; pull.sha = tip(pull.branch); save() }

if (args[0] === "repo") say({ nameWithOwner: name, visibility: repository.visibility, viewerPermission: repository.writers.includes(who) ? "WRITE" : "READ", mergeCommitAllowed: repository.ways.includes("merge"), squashMergeAllowed: repository.ways.includes("squash"), rebaseMergeAllowed: repository.ways.includes("rebase") })
if (args[1] === "list") say(repository.pulls.filter((pull) => pull.branch === after("--head")).map(seen).reverse())
if (args[1] === "create") {
  const branch = after("--head"), base = after("--base")
  if (!tip(branch)) no(`GraphQL: Head ref must be a branch (createPullRequest)`)
  const number = repository.pulls.length + 1
  repository.pulls.push({ number, base, branch, title: after("--title"), body: after("--body"), state: "OPEN" }); save()
  say(`https://github.com/${name}/pull/${number}\n`)
}
const pull = repository.pulls.find((own) => String(own.number) === args[2])
if (!pull) no(`no pull requests found for ${args[2]}`)
if (args[1] === "view") say(seen(pull))
if (args[1] === "close") { pull.state = "CLOSED"; pull.sha = tip(pull.branch); save(); say("") }
if (args[1] === "merge") {
  const head = tip(pull.branch), base = tip(pull.base)
  if (args.includes("--admin") || args.includes("--auto")) no("nobody may do that here")
  if (after("--match-head-commit") !== head) no("GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)")
  const way = ["merge", "squash", "rebase"].find((own) => args.includes(`--${own}`))
  if (!repository.ways.includes(way)) no(`GraphQL: ${way} merges are not allowed on this repository. (mergePullRequest)`)
  const tree = git("merge-tree", "--write-tree", base, head).split("\n")[0]
  const made = git("-c", "user.name=GitHub", "-c", "user.email=noreply@example.test", "commit-tree", tree, "-p", base, ...(way === "merge" ? ["-p", head] : []), "-m", way === "merge" ? `Merge pull request #${pull.number}` : `${pull.title} (#${pull.number})`)
  git("update-ref", `refs/heads/${pull.base}`, made)
  pull.state = "MERGED"; pull.sha = head; pull.way = way; save(); say("")
}
no(`unknown command ${args.join(" ")}`)
