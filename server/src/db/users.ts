import type { Database } from "bun:sqlite";

export interface User {
  id: number;
  login: string;
  name: string;
}

/**
 * Returns the user with this Tailscale login, creating it (or refreshing its name) as
 * needed. Without a name, a new user is named after the login and an existing one keeps its name.
 */
export function upsertUser(db: Database, login: string, name: string | null): User {
  return db
    .query<User, { login: string; name: string | null }>(
      `INSERT INTO user (tailscale_login, name) VALUES ($login, COALESCE($name, $login))
       ON CONFLICT (tailscale_login) DO UPDATE SET name = $name WHERE $name IS NOT NULL AND name IS NOT $name
       RETURNING id, tailscale_login AS login, name`,
    )
    .get({ login, name })
    ?? db
      .query<User, { login: string }>("SELECT id, tailscale_login AS login, name FROM user WHERE tailscale_login = $login")
      .get({ login })!;
}
