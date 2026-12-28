import { describe, expect, test } from "bun:test";
import {
  encryptPush,
  fromBase64Url,
  generateVapidKeys,
  toBase64Url,
  vapidAuthorization,
  VAPID_SUBJECT,
} from "../src/push/crypto.ts";
import { RFC } from "./push-fixtures.ts";

const bytes = (text: string) => fromBase64Url(text)!;
const jwk = (publicKey: string, d: string) => {
  const raw = bytes(publicKey);
  return { kty: "EC", crv: "P-256", x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)), d };
};
const ecdh = { name: "ECDH", namedCurve: "P-256" };
const device = { p256dh: RFC.uaPublic, auth: RFC.auth };

/** What the device does with a body (RFC 8188 header, then the keys of RFC 8291 section 3.4). */
async function decrypt(body: Uint8Array<ArrayBuffer>): Promise<string> {
  const salt = body.slice(0, 16);
  const idLength = body[20]!;
  const serverPublic = body.slice(21, 21 + idLength);
  const privateKey = await crypto.subtle.importKey("jwk", jwk(RFC.uaPublic, RFC.uaPrivate), ecdh, false, ["deriveBits"]);
  const publicKey = await crypto.subtle.importKey("raw", serverPublic, ecdh, false, []);
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  const hkdf = async (s: Uint8Array<ArrayBuffer>, ikm: ArrayBuffer, info: Uint8Array<ArrayBuffer>, length: number) => {
    const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s, info }, key, length * 8);
  };
  const info = (...parts: (string | Uint8Array)[]) =>
    new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p as string))));
  const ikm = await hkdf(bytes(RFC.auth), secret, info("WebPush: info\0", bytes(RFC.uaPublic), serverPublic), 32);
  const cek = await hkdf(salt, ikm, info("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, info("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, body.slice(21 + idLength)));
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

describe("encryptPush", () => {
  test("gives the body of the RFC 8291 example byte for byte", async () => {
    const keys = {
      privateKey: await crypto.subtle.importKey("jwk", jwk(RFC.asPublic, RFC.asPrivate), ecdh, false, ["deriveBits"]),
      publicKey: await crypto.subtle.importKey("raw", bytes(RFC.asPublic), ecdh, true, []),
    };
    const body = await encryptPush(bytes(RFC.plaintext), device, { salt: bytes(RFC.salt), keys });
    expect(toBase64Url(body)).toBe(RFC.body);
  });

  test("with fresh keys the device can read it, and no two messages are alike", async () => {
    const message = new TextEncoder().encode("Pulire i filtri, è ora");
    const first = await encryptPush(message, device);
    const second = await encryptPush(message, device);
    expect(await decrypt(first)).toBe("Pulire i filtri, è ora");
    expect(toBase64Url(first)).not.toBe(toBase64Url(second));
    expect(first.slice(0, 16)).not.toEqual(second.slice(0, 16));
  });
});

test("the VAPID token is signed by the server key and bound to the push service", async () => {
  const keys = await generateVapidKeys();
  const now = Date.parse("2026-12-28T08:00:00Z");
  const header = await vapidAuthorization(new URL("https://web.push.apple.com/abc/def"), keys, now);
  const [, token, publicKey] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
  expect(publicKey).toBe(keys.publicKey);
  const [head, claims, signature] = token!.split(".") as [string, string, string];
  const read = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part)));
  expect(read(head)).toEqual({ typ: "JWT", alg: "ES256" });
  expect(read(claims)).toEqual({ aud: "https://web.push.apple.com", exp: now / 1000 + 12 * 3600, sub: VAPID_SUBJECT });
  expect(VAPID_SUBJECT).toBe("https://github.com/andreacanton/tamia");
  const ecdsa = { name: "ECDSA", namedCurve: "P-256" };
  const key = await crypto.subtle.importKey("raw", bytes(publicKey!), ecdsa, false, ["verify"]);
  const signed = (text: string) =>
    crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, bytes(signature), new TextEncoder().encode(text));
  expect(await signed(`${head}.${claims}`)).toBe(true);
  expect(await signed(`${head}.${claims}x`)).toBe(false);
});
