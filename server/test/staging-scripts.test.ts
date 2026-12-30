import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = join(import.meta.dir, "../../scripts");

// The scripts run in a temp folder with fake docker, curl and gh first in PATH, so
// nothing real is touched. Git is the real one: `root/repo` is a clone of `root/origin`.
let root: string;
let fake: string;

const env = (extra: Record<string, string> = {}) => ({
  PATH: `${join(root, "bin")}:${process.env.PATH}`,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.test",
  ...extra,
});

function git(repo: string, ...args: string[]) {
  const r = Bun.spawnSync(["git", "-C", join(root, repo), ...args], { env: env() });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

function exe(name: string, body: string) {
  const path = join(root, "bin", name);
  writeFileSync(path, `#!/usr/bin/env bash\nF="${fake}"\n${body}\n`);
  chmodSync(path, 0o755);
}

const get = (name: string) => (existsSync(join(fake, name)) ? readFileSync(join(fake, name), "utf8") : "");
const put = (name: string, value = "") => writeFileSync(join(fake, name), value);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tamia-staging-"));
  fake = join(root, "fake");
  for (const d of [fake, join(root, "bin"), join(root, "origin/scripts")]) mkdirSync(d, { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("staging-deploy.sh", () => {
  let commit: string;
  const db = () => join(root, "repo/data/staging/tamia.db");
  const calls = () => get("calls").split("\n").filter(Boolean);

  beforeEach(() => {
    copyFileSync(join(SCRIPTS, "staging-deploy.sh"), join(root, "origin/scripts/staging-deploy.sh"));
    writeFileSync(join(root, "origin/scripts/staging-seed.ts"), "seed from main");
    writeFileSync(join(root, "origin/docker-compose.staging.yml"), "from main");
    git("origin", "init", "--quiet", "--initial-branch=main");
    git("origin", "add", ".");
    git("origin", "commit", "--quiet", "-m", "First");
    // The branch changes everything the host must keep taking from main.
    git("origin", "checkout", "--quiet", "-b", "feature");
    writeFileSync(join(root, "origin/docker-compose.staging.yml"), "from the branch");
    writeFileSync(join(root, "origin/scripts/staging-seed.ts"), "seed from the branch");
    git("origin", "commit", "--quiet", "-am", "Branch");
    commit = git("origin", "rev-parse", "HEAD");
    git("origin", "checkout", "--quiet", "main");
    git("", "clone", "--quiet", "origin", "repo");

    exe("docker", `echo "$*" >> "$F/calls"
case "$*" in
  *" up "*) cp docker-compose.staging.yml "$F/compose_file" ;;
  *" exec "*) cat > "$F/seed" ;;
  *" logs "*) cat "$F/logs" ;;
  build*) tar -xO docker-compose.staging.yml > "$F/built"; [[ ! -e "$F/build_fail" ]] ;;
  "image inspect"*) echo sha256:same ;;
esac`);
    // Up unless a test says otherwise; "old_db" fails for as long as the database is there.
    exe("curl", `[[ ! -e "$F/down" ]] && [[ ! -e "$F/old_db" || ! -e data/staging/tamia.db ]]`);
  });

  function deploy(args: string[], ssh?: string) {
    const r = Bun.spawnSync([join(root, "repo/scripts/staging-deploy.sh"), ...args], {
      env: env({ START_TRIES: "1", ...(ssh !== undefined && { SSH_ORIGINAL_COMMAND: ssh }) }),
    });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  }
  function withDatabase() {
    mkdirSync(join(root, "repo/data/staging"), { recursive: true });
    writeFileSync(db(), "data");
  }

  test("builds the commit, and takes the rest from main", () => {
    withDatabase();
    const r = deploy([commit]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(get("built")).toBe("from the branch");
    expect(get("compose_file")).toBe("from main");
    expect(get("seed")).toBe("seed from main");
    expect(existsSync(db())).toBe(true);
  });

  test("reads the commit from the SSH command when the key forces the script", () => {
    expect(deploy([], commit).code).toBe(0);
    expect(get("built")).toBe("from the branch");
  });

  test.each(["", "main", "abc123", "$(touch pwned)", "; touch pwned"])("refuses %p instead of a commit", (command) => {
    expect(deploy([], command).code).toBe(1);
    expect(calls()).toEqual([]);
    expect(existsSync(join(root, "repo/pwned"))).toBe(false);
  });

  test("refuses other options after the commit", () => {
    expect(deploy([], `${commit} --other`).code).toBe(1);
    expect(deploy([], `${commit} --reset more`).code).toBe(1);
    expect(calls()).toEqual([]);
  });

  test("refuses a commit that is on no branch of origin", () => {
    git("origin", "checkout", "--quiet", "--detach");
    git("origin", "commit", "--quiet", "--allow-empty", "-m", "As from a fork");
    const loose = git("origin", "rev-parse", "HEAD");
    git("repo", "fetch", "--quiet", "origin", loose);
    const r = deploy([loose]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("on no branch of origin");
    expect(calls()).toEqual([]);
  });

  test("leaves staging as it was when the build fails", () => {
    withDatabase();
    put("build_fail");
    expect(deploy([commit, "--reset"]).code).not.toBe(0);
    expect(calls().some((c) => / (up|down)\b/.test(c))).toBe(false);
    expect(existsSync(db())).toBe(true);
  });

  test("--reset removes the staging database only", () => {
    withDatabase();
    const production = join(root, "repo/data/tamia.db");
    writeFileSync(production, "real");
    expect(deploy([commit, "--reset"]).code).toBe(0);
    expect(existsSync(db())).toBe(false);
    expect(readFileSync(production, "utf8")).toBe("real");
  });

  test("starts from an empty database when it is newer than the commit", () => {
    withDatabase();
    put("old_db");
    put("logs", "error: database is at version 4, newer than the 3 known migrations");
    const r = deploy([commit]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("empty database");
    expect(existsSync(db())).toBe(false);
  });

  test("keeps the database when the server fails for another reason", () => {
    withDatabase();
    put("down");
    put("logs", "error: something else");
    const r = deploy([commit]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("something else");
    expect(existsSync(db())).toBe(true);
  });
});

describe("staging-gate.sh", () => {
  const COMMIT = "a".repeat(40);
  const ready = {
    number: 7,
    title: "Add a thing",
    body: "Part of #3",
    isDraft: false,
    isCrossRepository: false,
    headRefOid: COMMIT,
    closingIssuesReferences: [] as { number: number }[],
  };

  /** #3 is an issue, #4 a pull request, any other number does not exist. */
  function gate(prs: object[]) {
    put("prs", JSON.stringify(prs));
    exe("gh", `filter="\${*: -1}"
case "$1 $2" in
  "pr list") jq -c "$filter" "$F/prs" ;;
  "api repos/o/r/issues/3") echo '{}' | jq "$filter" ;;
  "api repos/o/r/issues/4") echo '{"pull_request":{}}' | jq "$filter" ;;
  *) exit 1 ;;
esac`);
    const output = join(fake, "output");
    rmSync(output, { force: true });
    const r = Bun.spawnSync([join(SCRIPTS, "staging-gate.sh"), "feature", COMMIT], {
      env: env({ GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: output }),
    });
    expect(r.stderr.toString()).toBe("");
    expect(r.exitCode).toBe(0);
    return { deploy: get("output").trim(), reason: r.stdout.toString() };
  }

  test.each([
    ["part of an issue", ready],
    ["closes an issue, in the text", { ...ready, body: "Text.\n\ncloses #3" }],
    ["linked on GitHub", { ...ready, body: "", closingIssuesReferences: [{ number: 3 }] }],
    ["the issue is not the first number", { ...ready, body: "Part of #4, part of #3" }],
    ["a title that only contains the letters", { ...ready, title: "Wipe the cache" }],
  ])("deploys: %s", (_name, pr) => {
    expect(gate([pr]).deploy).toBe("deploy=true");
  });

  test.each([
    ["draft", { ...ready, isDraft: true }, "draft"],
    ["WIP title", { ...ready, title: "WIP: add a thing" }, "WIP"],
    ["bracketed WIP title", { ...ready, title: "[wip] Add a thing" }, "WIP"],
    ["no issue", { ...ready, body: "See #3" }, "not linked"],
    ["no body", { ...ready, body: null }, "not linked"],
    ["a pull request instead of an issue", { ...ready, body: "Part of #4" }, "not linked"],
    ["an issue that does not exist", { ...ready, body: "Closes #99" }, "not linked"],
    ["an older commit", { ...ready, headRefOid: "b".repeat(40) }, "newer commit"],
    ["a branch with the same name in a fork", { ...ready, isCrossRepository: true }, "no open pull request"],
  ])("does not deploy: %s", (_name, pr, reason) => {
    const r = gate([pr]);
    expect(r.deploy).toBe("deploy=false");
    expect(r.reason).toContain(reason);
  });
});

test("staging-proxy.ts passes requests and open streams through", async () => {
  const target = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname !== "/stream") return new Response(req.headers.get("Tailscale-User-Login"));
      // Stays open after the first message, like /api/stream.
      return new Response(new ReadableStream({ start: (c) => c.enqueue("data: 1\n\n") }));
    },
  });
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
  const port = probe.port;
  await probe.stop(true);
  const proxy = Bun.spawn(["bun", "--no-env-file", join(SCRIPTS, "staging-proxy.ts")], {
    env: { PATH: process.env.PATH ?? "", LISTEN_PORT: String(port), TARGET_PORT: String(target.port) },
  });
  try {
    const url = `http://127.0.0.1:${port}`;
    const headers = { "Tailscale-User-Login": "alice@example.com" };
    let res: Response | undefined;
    for (let i = 0; i < 100 && !res; i++) res = await fetch(url, { headers }).catch(() => Bun.sleep(50).then(() => undefined));
    expect(await res?.text()).toBe("alice@example.com");

    const reader = (await fetch(`${url}/stream`)).body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: 1\n\n");
    await reader.cancel();
  } finally {
    proxy.kill();
    await target.stop(true);
  }
});

test("the staging icon is the app's icon with something over it", () => {
  const app = readFileSync(join(SCRIPTS, "../web/public/icon.svg"), "utf8").replace(/<\/svg>\s*$/, "");
  const staging = readFileSync(join(SCRIPTS, "staging-icon.svg"), "utf8");
  expect(staging.startsWith(app)).toBe(true);
  expect(staging.slice(app.length)).toContain("<path");
});

test("the staging manifest is the app's manifest with another name", async () => {
  const app = await Bun.file(join(SCRIPTS, "../web/public/manifest.webmanifest")).json();
  const staging = await Bun.file(join(SCRIPTS, "staging-manifest.webmanifest")).json();
  expect(staging).toEqual({ ...app, name: "Tamia Staging", short_name: "Tamia Staging" });
});
