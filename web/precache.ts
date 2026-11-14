import { createHash } from "node:crypto";

/**
 * Version of a build for the service worker's cache: a hash of the names and the CONTENTS of every
 * file, so any deployed change (even to `index.html` or an unhashed public file) gives a new worker.
 */
export function precacheVersion(files: Record<string, string | Uint8Array>): string {
  const hash = createHash("sha256");
  for (const name of Object.keys(files).sort()) {
    hash.update(`${name}\0`);
    hash.update(createHash("sha256").update(files[name]!).digest());
  }
  return hash.digest("hex").slice(0, 12);
}
