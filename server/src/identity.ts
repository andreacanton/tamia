// Who is making the request, as told by Tailscale.
//
// `tailscale serve` adds these headers to every request it proxies from a tailnet
// user, and strips any copy sent by the client. They can be trusted only because the
// server listens on 127.0.0.1, so the Tailscale proxy is the only way in.

export const LOGIN_HEADER = "Tailscale-User-Login";
export const NAME_HEADER = "Tailscale-User-Name";

export interface Identity {
  login: string;
  /** null when Tailscale sent no name: the stored one is kept (or the login used). */
  name: string | null;
}

const MAX_LOGIN = 320;
const MAX_NAME = 200;
// Logins are emails or `user@github`-style ids: printable, no spaces.
const VALID_LOGIN = /^[\x21-\x7e]+$/;

/**
 * Identity from the Tailscale headers, or from `devUser` (DEV_USER, development only)
 * when set. null if there is none or it is malformed.
 */
/** Whether `login` is acceptable as a Tailscale login (also used to check DEV_USER at startup). */
export function isValidLogin(login: string): boolean {
  return login.length > 0 && login.length <= MAX_LOGIN && VALID_LOGIN.test(login);
}

export function identityFrom(headers: Headers, devUser?: string): Identity | null {
  const login = (devUser ?? headers.get(LOGIN_HEADER) ?? "").trim();
  if (!isValidLogin(login)) return null;
  const rawName = devUser ? null : headers.get(NAME_HEADER);
  const name = rawName ? decodeRfc2047(rawName).trim().slice(0, MAX_NAME) : "";
  return { login, name: name || null };
}

/**
 * Tailscale encodes non-ASCII names as RFC 2047 Q-encoded words, e.g.
 * `=?utf-8?q?Andr=C3=A9a?=`. Anything else is returned unchanged.
 */
export function decodeRfc2047(value: string): string {
  const match = /^=\?utf-8\?q\?(.*)\?=$/i.exec(value);
  if (!match) return value;
  const bytes: number[] = [];
  const text = match[1]!;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "_") bytes.push(0x20);
    else if (ch === "=" && /^[0-9a-f]{2}$/i.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(ch.charCodeAt(0));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return value;
  }
}
