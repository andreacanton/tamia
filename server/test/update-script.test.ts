import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/update.sh");

// Runs scripts/update.sh in a temp folder with fake docker in PATH, so nothing
// real is touched. State lives in plain files. Git is the real one: `root/repo` is a
// clone of `root/origin`, a local repository.
let root: string;
let fake: string;
let template: string;

const GIT_ENV = {
  PATH: process.env.PATH ?? "",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.test",
};

function git(repo: string, ...args: string[]) {
  const r = Bun.spawnSync(["git", "-C", repo, ...args], { env: GIT_ENV });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

const head = (name = "repo") => git(join(root, name), "rev-parse", "HEAD");

/** Commits a file on the remote's main and returns the new commit. */
function release(path: string, content: string) {
  writeFileSync(join(root, "origin", path), content);
  git(join(root, "origin"), "add", ".");
  git(join(root, "origin"), "commit", "--quiet", "-m", `Change ${path}`);
  return head("origin");
}

beforeAll(() => {
  template = mkdtempSync(join(tmpdir(), "tamia-update-origin-"));
  mkdirSync(join(template, "scripts"));
  copyFileSync(SCRIPT, join(template, "scripts/update.sh"));
  chmodSync(join(template, "scripts/update.sh"), 0o755);
  writeFileSync(join(template, "docker-compose.yml"), "services: {}\n");
  git(template, "init", "--quiet", "--initial-branch=main");
  git(template, "add", ".");
  git(template, "commit", "--quiet", "-m", "First");
});

afterAll(() => rmSync(template, { recursive: true, force: true }));

const put = (name: string, value: string) => writeFileSync(join(fake, name), value);
const get = (name: string) => (existsSync(join(fake, name)) ? readFileSync(join(fake, name), "utf8") : "");
const calls = () => get("calls").split("\n").filter(Boolean);
const record = () => readFileSync(join(root, "data/.update-applied"), "utf8").trim();
const applied = () => record().split(" ")[0];

function exe(path: string, body: string) {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tamia-update-"));
  fake = join(root, "fake");
  const bin = join(root, "bin");
  for (const d of [fake, bin]) mkdirSync(d, { recursive: true });
  cpSync(template, join(root, "origin"), { recursive: true });
  git(root, "clone", "--quiet", "origin", "repo");
  exe(join(bin, "docker"), `F="${fake}"
case "$1 $2" in
  "compose pull")
    echo "pull $*" >> "$F/calls"
    [[ -e "$F/pull_fail" ]] && exit 1
    cp "$F/remote_image" "$F/local_image"
    ;;
  "compose up")
    echo "up $*" >> "$F/calls"
    cp docker-compose.yml "$F/compose_file"
    echo "\${DATA_DIR-unset}" > "$F/compose_data_dir"
    cp "$F/local_image" "$F/running_image"
    ;;
  "compose ps")
    echo cid123
    ;;
  "image inspect")
    if [[ "$4" == *Labels* ]]; then cat "$F/source"; exit 0; fi
    echo "$5" > "$F/inspected_image"
    cat "$F/local_image"
    ;;
  "inspect --format")
    case "$3" in
      *"Image"*) cat "$F/running_image" ;;
      *"Health"*) cat "$F/health" ;;
      *) exit 2 ;;
    esac
    ;;
  "image ls")
    echo "$*" > "$F/listed"
    cat "$F/untagged"
    ;;
  "image rm")
    echo "$*" >> "$F/removals"
    [[ -e "$F/rm_fail" ]] && exit 1
    exit 0
    ;;
  *) exit 2 ;;
esac`);
  put("source", "https://example.test/tamia\n");
  put("untagged", "");
  put("local_image", "sha256:aaa111\n");
  put("remote_image", "sha256:aaa111\n");
  put("running_image", "sha256:aaa111\n");
  put("health", "healthy\n");
  mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "data/.update-applied"), `sha256:aaa111 ${head()}\n`);
});

function run(env: Record<string, string | undefined> = {}) {
  const all: Record<string, string | undefined> = {
    ...GIT_ENV,
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
    HOME: root,
    DATA_DIR: join(root, "data"),
    HEALTH_TRIES: "1",
    ...env,
  };
  const defined = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<string, string>;
  const r = Bun.spawnSync(["bash", join(root, "repo/scripts/update.sh")], { env: defined });
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
}

describe("update.sh", () => {
  test("pulled image equals recorded and running image: exits 0 without running docker compose up", () => {
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("up to date");
    expect(calls().some((c) => c.startsWith("up"))).toBe(false);
  });

  test("new image: pulls, recreates with --no-build, waits for healthy, records the image ID", () => {
    put("remote_image", "sha256:bbb222\n");
    const r = run();
    expect(r.code).toBe(0);
    expect(calls()).toContain("up compose up -d --no-build");
    expect(r.out).toContain("sha256:bbb222");
    expect(r.out).toContain("healthy");
    expect(applied()).toBe("sha256:bbb222");
    // once applied, the following run is a no-op
    expect(run().out).toContain("up to date");
  });

  test("running container differs from recorded image: recreates even if .update-applied matches", () => {
    put("running_image", "sha256:old000\n");
    const r = run();
    expect(r.code).toBe(0);
    expect(calls()).toContain("up compose up -d --no-build");
    expect(applied()).toBe("sha256:aaa111");
  });

  test("container never healthy: exits non-zero and keeps the old record", () => {
    put("remote_image", "sha256:bbb222\n");
    put("health", "starting\n");
    const r = run();
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("not healthy");
    expect(applied()).toBe("sha256:aaa111");
  });

  test("a run that failed after pulling is retried on the next run", () => {
    put("remote_image", "sha256:bbb222\n");
    put("health", "unhealthy\n");
    expect(run().code).not.toBe(0);
    put("health", "healthy\n");
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("up to date");
    expect(applied()).toBe("sha256:bbb222");
  });

  test("failed pull fails without running docker compose up", () => {
    put("pull_fail", "1");
    const r = run();
    expect(r.code).not.toBe(0);
    expect(calls().some((c) => c.startsWith("up"))).toBe(false);
    expect(applied()).toBe("sha256:aaa111");
  });

  test("rejects an invalid HEALTH_TRIES before touching anything", () => {
    const r = run({ HEALTH_TRIES: "abc" });
    expect(r.code).not.toBe(0);
    expect(calls()).toEqual([]);
  });

  test("takes DATA_DIR and TAMIA_IMAGE from .env and does not override DATA_DIR for compose", () => {
    const dataDir = join(root, "ssd");
    const customImage = "ghcr.io/andreacanton/tamia:sha-1234567";
    writeFileSync(join(root, "repo/.env"), `PORT=3200\nDATA_DIR=${dataDir}\nTAMIA_IMAGE=${customImage}\n`);
    put("remote_image", "sha256:bbb222\n");
    const r = run({ DATA_DIR: undefined });
    expect(r.code).toBe(0);
    expect(get("compose_data_dir").trim()).toBe("unset");
    expect(get("inspected_image").trim()).toBe(customImage);
    expect(readFileSync(join(dataDir, ".update-applied"), "utf8").trim()).toBe(`sha256:bbb222 ${head()}`);
  });
});

describe("update.sh git clone", () => {
  const ups = () => calls().filter((c) => c.startsWith("up"));

  test("new commit with the same image: updates the clone, applies the new compose file and records the commit", () => {
    const commit = release("docker-compose.yml", "services: { tamia: {} }\n");
    const r = run();
    expect(r.code).toBe(0);
    expect(head()).toBe(commit);
    expect(ups()).toHaveLength(1);
    expect(get("compose_file")).toBe("services: { tamia: {} }\n");
    expect(record()).toBe(`sha256:aaa111 ${commit}`);
    expect(run().out).toContain("up to date");
    expect(ups()).toHaveLength(1);
  });

  test("a commit that failed to become healthy is retried on the next run", () => {
    const commit = release("docker-compose.yml", "services: { tamia: {} }\n");
    put("health", "unhealthy\n");
    expect(run().code).not.toBe(0);
    put("health", "healthy\n");
    expect(run().out).toContain("update done");
    expect(record()).toBe(`sha256:aaa111 ${commit}`);
  });

  test("a new version of the script lets the current run finish and is used by the next one", () => {
    // Longer than the original and wrong from the first line, so reading any of it fails.
    release("scripts/update.sh", `#!/usr/bin/env bash\n${"echo new script; exit 7\n".repeat(1000)}`);
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("update done");
    expect(r.out).not.toContain("new script");
    expect(run()).toEqual({ code: 7, out: "new script\n" });
  });

  test("a record without the commit is applied again once and completed", () => {
    writeFileSync(join(root, "data/.update-applied"), "sha256:aaa111\n");
    expect(run().out).toContain("update done");
    expect(record()).toBe(`sha256:aaa111 ${head()}`);
    expect(run().out).toContain("up to date");
  });

  test("a clone on another branch or a detached HEAD goes back to main", () => {
    const repo = join(root, "repo");
    for (const args of [["checkout", "--quiet", "-b", "try-something"], ["checkout", "--quiet", "--detach"]]) {
      git(repo, ...args);
      const commit = release("notes.md", args.join(" "));
      const r = run();
      expect(r.code).toBe(0);
      expect(r.out).toContain("switching back to main");
      expect(git(repo, "symbolic-ref", "--short", "HEAD")).toBe("main");
      expect(head()).toBe(commit);
    }
  });

  test("a clone that cannot fast-forward fails before touching docker and keeps the local edit", () => {
    const local = join(root, "repo/docker-compose.yml");
    writeFileSync(local, "services: { local: {} }\n");
    release("docker-compose.yml", "services: { tamia: {} }\n");
    put("remote_image", "sha256:bbb222\n");
    const before = record();
    expect(run().code).not.toBe(0);
    expect(calls()).toEqual([]);
    expect(record()).toBe(before);
    expect(readFileSync(local, "utf8")).toBe("services: { local: {} }\n");
  });
});

describe("update.sh image cleanup", () => {
  const removed = () => get("removals").split("\n").filter(Boolean);

  beforeEach(() => {
    put("remote_image", "sha256:bbb222\n");
    put("untagged", "sha256:aaa111\nsha256:older0\n");
  });

  test("after a healthy update removes the untagged images of the same source, and only those", () => {
    const r = run();
    expect(r.code).toBe(0);
    expect(removed()).toEqual(["image rm sha256:aaa111", "image rm sha256:older0"]);
    expect(r.out).toContain("removed 2 replaced image(s)");
    expect(get("listed")).toContain("--filter dangling=true");
    expect(get("listed")).toContain("--filter label=org.opencontainers.image.source=https://example.test/tamia");
  });

  test("never removes the deployed image, even if it is untagged", () => {
    put("untagged", "sha256:bbb222\nsha256:aaa111\n");
    expect(run().code).toBe(0);
    expect(removed()).toEqual(["image rm sha256:aaa111"]);
  });

  test("an image without a source label removes nothing", () => {
    for (const source of ["\n", "<no value>\n"]) {
      put("source", source);
      put("running_image", "sha256:aaa111\n");
      expect(run().code).toBe(0);
    }
    expect(get("listed")).toBe("");
    expect(removed()).toEqual([]);
  });

  test("removes nothing when up to date or when the update fails", () => {
    put("health", "unhealthy\n");
    expect(run().code).not.toBe(0);
    put("health", "healthy\n");
    put("remote_image", "sha256:aaa111\n");
    put("running_image", "sha256:aaa111\n");
    expect(run().out).toContain("up to date");
    expect(removed()).toEqual([]);
  });

  test("a failed removal is a warning: the update still succeeds and is recorded", () => {
    put("rm_fail", "1");
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("warning: could not remove every replaced image");
    expect(applied()).toBe("sha256:bbb222");
  });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));
