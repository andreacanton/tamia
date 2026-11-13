import { describe, expect, test } from "bun:test";
import { decodeRfc2047, identityFrom } from "../src/identity.ts";

describe("identityFrom", () => {
  test("reads login and name from the Tailscale headers", () => {
    const headers = new Headers({ "Tailscale-User-Login": "marta@example.com", "Tailscale-User-Name": "Marta" });
    expect(identityFrom(headers)).toEqual({ login: "marta@example.com", name: "Marta" });
  });

  test("name is null when Tailscale sends none", () => {
    const headers = new Headers({ "Tailscale-User-Login": "marta@example.com" });
    expect(identityFrom(headers)).toEqual({ login: "marta@example.com", name: null });
  });

  test("no identity without the login header", () => {
    expect(identityFrom(new Headers())).toBeNull();
  });

  test("malformed logins are refused", () => {
    for (const login of ["has space@example.com", "x".repeat(321)]) {
      expect(identityFrom(new Headers({ "Tailscale-User-Login": login }))).toBeNull();
    }
  });

  test("devUser stands in for the headers and ignores the sent ones", () => {
    const headers = new Headers({ "Tailscale-User-Login": "other@example.com", "Tailscale-User-Name": "Other" });
    expect(identityFrom(headers, "dev@example.com")).toEqual({ login: "dev@example.com", name: null });
  });
});

describe("decodeRfc2047", () => {
  test("non-ASCII names arrive RFC 2047 encoded", () => {
    expect(decodeRfc2047("=?utf-8?q?Andr=C3=A9a_Rossi?=")).toBe("Andréa Rossi");
    expect(decodeRfc2047("Plain")).toBe("Plain");
    expect(decodeRfc2047("=?utf-8?q?bad=FF?=")).toBe("=?utf-8?q?bad=FF?=");
  });
});
