// Whether the Pilot's web and its API run the same commit (#791). The web is
// Vercel's build of main, deployed on a push that affects it; the API is Suga's build of
// the deploy branch, moved only by a release (release.ts). On 2026-12-13
// Vercel's build of one commit failed and the web stayed a commit behind the
// API and the database for hours, unnoticed. .github/workflows/pilot-drift.yml
// runs this after every release and every half hour: it reads the web's
// public/version.json (apps/web/scripts/version-file.mjs) and the API's
// `build.commit` on /healthz, asked through the web's own /waste-api door, so
// what is compared is the API the web reaches.
//
// Two commits that differ only where CI does not run (ci.yml's paths-ignore:
// documentation and handoff notes) are the same build, since such a push
// starts no CI and so no release while Vercel still deploys it. Nor is a web
// behind the API by changes the web is not built from (a migration, the API,
// the worker): Vercel skips that build as not affected, and the web it leaves
// up is the web main would build. Only the web may be behind so; an API behind
// by the same files is a release that never came. While CI or a
// release is under way on main, a difference is that release's to settle and
// the post-release run judges it, so the check stands aside. Otherwise a
// difference is watched for DRIFT_TIMEOUT_MS, longer than a deploy takes, and
// still there it fails with both commits.
import { HealthResponse } from "@waste/contracts/health"

import { gitHubRepository, type Repository } from "./github"

export const DRIFT_TIMEOUT_MS = 20 * 60_000
export const DRIFT_INTERVAL_MS = 30_000

/** What CI's paths-ignore leaves out (.github/workflows/ci.yml): a change touching only these starts no run, and so no release. */
export const UNRELEASED_PATHS = [/^docs\//, /\.md$/, /^\.remember\//]

/** What the web is not built from, so Vercel may skip a push touching only these: every workspace package outside the web's own dependencies (drift.test.ts holds the list to them), the Supabase project and the workflows. A path not named here, the lockfile included, counts as the web's. */
export const NOT_THE_WEBS_PATHS = [/^apps\/(api|driver|pilot|site|worker)\//, /^packages\/(db|documents|process|routing|server)\//, /^supabase\//, /^\.github\//]

/** The workflows whose run on main may move either side: CI, and the release after it. */
export const RELEASING_WORKFLOWS = ["ci.yml", "pilot-database.yml"]

export type Reading = { commit: string } | { problem: string }
export type Commits = { web: Reading; api: Reading }

const COMMIT = /^[0-9a-f]{40}$/

/** The web's commit, read off its public/version.json. */
export function webCommitOf(status: number, body: unknown): Reading {
  if (status !== 200) return { problem: `GET /version.json answered ${status}` }
  const commit = (body as { commit?: unknown } | null)?.commit
  if (commit === null) return { problem: "GET /version.json names no commit: the web was built without NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA" }
  if (typeof commit !== "string" || !COMMIT.test(commit)) return { problem: "GET /version.json answered a body that is not a version" }
  return { commit }
}

/** The API's commit, read off /healthz's `build.commit`. */
export function apiCommitOf(status: number, body: unknown): Reading {
  if (status !== 200) return { problem: `GET /waste-api/healthz answered ${status}` }
  const parsed = HealthResponse.safeParse(body)
  if (!parsed.success) return { problem: "GET /waste-api/healthz answered a body that is not a health response" }
  if (parsed.data.build === null) return { problem: "GET /waste-api/healthz names no build" }
  return { commit: parsed.data.build.commit }
}

async function getJson(url: URL): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, { headers: { "cache-control": "no-cache", pragma: "no-cache" }, redirect: "manual", signal: AbortSignal.timeout(10_000) })
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  return { status: response.status, body }
}

async function reading(read: () => Promise<Reading>): Promise<Reading> {
  try {
    return await read()
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) }
  }
}

/** Both commits, as the deployed Pilot answers them now. */
export async function readCommits(webUrl: string): Promise<Commits> {
  const base = webUrl.endsWith("/") ? webUrl : `${webUrl}/`
  const [web, api] = await Promise.all([
    reading(async () => {
      const { status, body } = await getJson(new URL("version.json", base))
      return webCommitOf(status, body)
    }),
    reading(async () => {
      const { status, body } = await getJson(new URL("waste-api/healthz", base))
      return apiCommitOf(status, body)
    }),
  ])
  return { web, api }
}

export type Judgement = { same: true; line: string } | { same: false; line: string }

const within = (file: string, paths: readonly RegExp[]): boolean => paths.some((path) => path.test(file))

/** Whether every file in a change lies where no release follows it. */
export const onlyUnreleased = (files: readonly string[]): boolean => files.every((file) => within(file, UNRELEASED_PATHS))

/** Whether no file in a change is one the web is built from. */
export const noneTheWebs = (files: readonly string[]): boolean => files.every((file) => within(file, NOT_THE_WEBS_PATHS) || within(file, UNRELEASED_PATHS))

type Compare = { status: string; files?: { filename: string; previous_filename?: string }[] }

/** What lies between two commits of main: the files, a moved one under both its names, and the commit that follows the other. */
export type Difference = { files: string[]; newer: string }
export type Between = (a: string, b: string) => Promise<Difference | null>

/** The difference between two commits of main, in whichever order one follows the other; null where they diverged or the list is cut. */
export async function differenceBetween(repo: Pick<Repository, "read">, a: string, b: string): Promise<Difference | null> {
  let newer = b
  let compare = await repo.read<Compare>(`/compare/${a}...${b}`, `comparing ${a} with ${b}`)
  if (compare.status === "behind") {
    newer = a
    compare = await repo.read<Compare>(`/compare/${b}...${a}`, `comparing ${b} with ${a}`)
  }
  if (compare.status === "identical") return { files: [], newer }
  if (compare.status !== "ahead" || compare.files === undefined || compare.files.length >= 300) return null
  return { files: compare.files.flatMap((file) => (file.previous_filename === undefined ? [file.filename] : [file.previous_filename, file.filename])), newer }
}

export async function judge(commits: Commits, between: Between): Promise<Judgement> {
  const { web, api } = commits
  if ("problem" in web || "problem" in api) {
    const said = (side: string, r: Reading) => ("problem" in r ? `${side}: ${r.problem}` : `${side} ${r.commit}`)
    return { same: false, line: `cannot compare: ${said("web", web)}; ${said("API", api)}` }
  }
  if (web.commit === api.commit) return { same: true, line: `web and API both run ${web.commit}` }
  const difference = await between(api.commit, web.commit)
  if (difference !== null && onlyUnreleased(difference.files)) return { same: true, line: `web runs ${web.commit} and API ${api.commit}, which differ only in documentation` }
  if (difference !== null && difference.newer === api.commit && noneTheWebs(difference.files)) {
    return { same: true, line: `web runs ${web.commit}, behind API ${api.commit} only by changes the web is not built from` }
  }
  return { same: false, line: `web runs ${web.commit} but API runs ${api.commit}` }
}

type Runs = { workflow_runs: { status: string; html_url: string }[] }

/** A CI or release run on main still under way, by its URL; null where none is. */
export async function releaseUnderWay(repo: Repository): Promise<string | null> {
  for (const workflow of RELEASING_WORKFLOWS) {
    const { workflow_runs } = await repo.read<Runs>(`/actions/workflows/${workflow}/runs?branch=main&per_page=10`, `listing ${workflow}'s runs on main`)
    const running = workflow_runs.find((run) => run.status !== "completed")
    if (running !== undefined) return running.html_url
  }
  return null
}

export type WatchOptions = {
  read: () => Promise<Commits>
  between: Between
  underWay: () => Promise<string | null>
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  log?: (line: string) => void
}

export type Outcome = { verdict: "same" | "standing-aside"; line: string }

/** Watches until both sides agree, a release is under way, or the difference outlasts DRIFT_TIMEOUT_MS, which throws with both commits. */
export async function watchDrift({
  read,
  between,
  underWay,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (line) => console.log(line),
}: WatchOptions): Promise<Outcome> {
  const deadline = now() + DRIFT_TIMEOUT_MS
  for (let count = 1; ; count += 1) {
    const judgement = await judge(await read(), between)
    if (judgement.same) {
      log(`observation ${count}: ${judgement.line}`)
      return { verdict: "same", line: judgement.line }
    }
    const running = await underWay()
    if (running !== null) {
      const line = `${judgement.line}, while a release is under way (${running}); the check after it judges`
      log(`observation ${count}: ${line}`)
      return { verdict: "standing-aside", line }
    }
    log(`observation ${count}: not yet — ${judgement.line}`)
    if (now() + DRIFT_INTERVAL_MS > deadline) {
      throw new Error(`The Pilot's web and API still differ after ${DRIFT_TIMEOUT_MS / 60_000} minutes: ${judgement.line}`)
    }
    await sleep(DRIFT_INTERVAL_MS)
  }
}

if (process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const webUrl = process.env.PILOT_WEB_URL ?? ""
  if (webUrl === "") throw new Error("PILOT_WEB_URL is not set")
  const repo = gitHubRepository({ repository: process.env.GITHUB_REPOSITORY ?? "", token: process.env.GITHUB_TOKEN ?? "", apiUrl: process.env.GITHUB_API_URL })
  try {
    const outcome = await watchDrift({ read: () => readCommits(webUrl), between: (a, b) => differenceBetween(repo, a, b), underWay: () => releaseUnderWay(repo) })
    if (outcome.verdict === "standing-aside") console.log(`::notice title=Pilot drift::${outcome.line}`)
  } catch (error) {
    console.log(`::error title=Pilot drift::${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
