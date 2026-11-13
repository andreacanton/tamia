import { isValidLogin } from "./identity.ts";

export interface Config {
  databasePath: string;
  port: number;
  /** Simulated Tailscale login, development only. */
  devUser: string | undefined;
}

export const DEFAULT_PORT = 3200;

export function loadConfig(env: Record<string, string | undefined>): Config {
  const databasePath = env.DATABASE_PATH;
  if (!databasePath) throw new Error("DATABASE_PATH is not set");

  const port = Number(env.PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`invalid PORT: ${env.PORT}`);

  const devUser = env.DEV_USER?.trim() || undefined;
  // DEV_USER would let anyone in as that user: it must never reach production.
  if (devUser && env.NODE_ENV === "production") {
    throw new Error("DEV_USER is set with NODE_ENV=production: remove it, identity must come from Tailscale");
  }

  // identityFrom would reject it on every request, ending in 401s with no hint why.
  if (devUser && !isValidLogin(devUser)) {
    throw new Error(`invalid DEV_USER: ${devUser} (must look like a Tailscale login, printable and without spaces)`);
  }

  return { databasePath, port, devUser };
}
