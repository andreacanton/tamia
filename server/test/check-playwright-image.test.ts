import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/check-playwright-image.ts");

const dir = mkdtempSync(join(tmpdir(), "tamia-pw-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const lockWith = (version: string) =>
  `{\n  "lockfileVersion": 1,\n  "packages": {\n    "@playwright/test": ["@playwright/test@${version}", "", {}, "sha512-x"],\n    "playwright": ["playwright@9.9.9", "", {}, "sha512-y"],\n  }\n}\n`;

function run(lock: string, imageVersion?: string) {
  const lockPath = join(dir, "bun.lock");
  writeFileSync(lockPath, lock);
  const env: Record<string, string> = { PATH: process.env.PATH ?? "" };
  if (imageVersion !== undefined) env.PLAYWRIGHT_VERSION = imageVersion;
  const p = Bun.spawnSync(["bun", SCRIPT, lockPath], { env });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("check-playwright-image", () => {
  test("passes silently when the image matches the lockfile", () => {
    const r = run(lockWith("1.2.3"), "1.2.3");
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(r.err).toBe("");
  });

  test("fails with both versions and the build command on a mismatch", () => {
    const r = run(lockWith("1.2.3"), "1.2.2");
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("1.2.3");
    expect(r.err).toContain("1.2.2");
    expect(r.err).toContain("docker build");
    expect(r.err).toContain("Ciclope");
  });

  test("fails when the image does not declare a version", () => {
    const r = run(lockWith("1.2.3"));
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("1.2.3");
    expect(r.err).toContain("docker build");
  });

  test("fails when the lockfile has no @playwright/test entry", () => {
    const r = run('{ "packages": {} }', "1.2.3");
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("@playwright/test");
  });
});
