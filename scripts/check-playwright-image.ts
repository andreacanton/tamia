// Checks that the Playwright version baked into the CI image (env PLAYWRIGHT_VERSION)
// equals the @playwright/test version in bun.lock. Silent with exit 0 on a match.
//   bun scripts/check-playwright-image.ts [lockfile]
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The CI image is shared with Ciclope and built from its repository, not from this one.
const BUILD_COMMAND = "docker build --pull -t ciclope-ci:bun -f .forgejo/ci-image/Dockerfile .forgejo/ci-image";

/** Version of @playwright/test pinned in a bun.lock text. */
function lockedPlaywrightVersion(lock: string): string {
  const m = /"@playwright\/test":\s*\[\s*"@playwright\/test@([^"]+)"/.exec(lock);
  if (!m) throw new Error("bun.lock has no @playwright/test entry");
  return m[1]!;
}

if (import.meta.main) {
  try {
    const lockPath = process.argv[2] ?? join(import.meta.dir, "../bun.lock");
    const locked = lockedPlaywrightVersion(readFileSync(lockPath, "utf8"));
    const image = process.env.PLAYWRIGHT_VERSION;
    if (image !== locked) {
      console.error(
        `The CI image has Playwright ${image || "(unknown: PLAYWRIGHT_VERSION is not set)"}, ` +
          `but bun.lock pins @playwright/test ${locked}.\n` +
          `Rebuild the image on the NAS from the Ciclope repository (its Dockerfile default must be ${locked}):\n  ${BUILD_COMMAND}`,
      );
      process.exit(1);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
