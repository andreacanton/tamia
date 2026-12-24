import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/update.sh");

// Runs scripts/update.sh in a temp folder with fake docker in PATH, so nothing
// real is touched. State lives in plain files.
let root: string;
let fake: string;

const put = (name: string, value: string) => writeFileSync(join(fake, name), value);
const get = (name: string) => (existsSync(join(fake, name)) ? readFileSync(join(fake, name), "utf8") : "");
const calls = () => get("calls").split("\n").filter(Boolean);
const applied = () => readFileSync(join(root, "data/.update-applied"), "utf8").trim();

function exe(path: string, body: string) {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tamia-update-"));
  fake = join(root, "fake");
  const bin = join(root, "bin");
  const repo = join(root, "repo");
  for (const d of [fake, bin, join(repo, "scripts")]) mkdirSync(d, { recursive: true });
  copyFileSync(SCRIPT, join(repo, "scripts/update.sh"));
  chmodSync(join(repo, "scripts/update.sh"), 0o755);
  exe(join(bin, "docker"), `F="${fake}"
case "$1 $2" in
  "compose pull")
    echo "pull $*" >> "$F/calls"
    [[ -e "$F/pull_fail" ]] && exit 1
    cp "$F/remote_image" "$F/local_image"
    ;;
  "compose up")
    echo "up $*" >> "$F/calls"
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
  writeFileSync(join(root, "data/.update-applied"), "sha256:aaa111\n");
});

function run(env: Record<string, string | undefined> = {}) {
  const all: Record<string, string | undefined> = {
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
    expect(readFileSync(join(dataDir, ".update-applied"), "utf8").trim()).toBe("sha256:bbb222");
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
