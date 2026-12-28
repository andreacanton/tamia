// Web Push encryption (RFC 8291, `aes128gcm`) and server identification (VAPID, RFC 8292) with WebCrypto.

/** The record size written in the header: one record holds the whole message. */
const RECORD_SIZE = 4096;
/** Half of the 24 hours a push service accepts at most. */
const TOKEN_SECONDS = 12 * 3600;
/** Contact of the application server (RFC 8292 `sub`): the project, never a person. */
export const VAPID_SUBJECT = "https://github.com/andreacanton/tamia";

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;

export const toBase64Url = (bytes: ArrayBuffer | Uint8Array): string => Buffer.from(bytes as Uint8Array).toString("base64url");

/** null unless `text` is unpadded base64url. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  return new Uint8Array(Buffer.from(text, "base64url"));
}

const utf8 = (text: string) => new TextEncoder().encode(text);

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: ArrayBuffer | Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** A device's public key, 65 bytes uncompressed. Throws when the point is not on the curve. */
export const importDeviceKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey("raw", raw, ECDH, false, []);

/** What a push is encrypted with; new for every message unless a test fixes it. */
export interface Ephemeral {
  salt: Uint8Array<ArrayBuffer>;
  keys: CryptoKeyPair;
}

async function ephemeral(): Promise<Ephemeral> {
  return {
    salt: crypto.getRandomValues(new Uint8Array(16)),
    keys: (await crypto.subtle.generateKey(ECDH, false, ["deriveBits"])) as CryptoKeyPair,
  };
}

/** The request body for `plaintext`, readable only by the device that owns `p256dh` and `auth`. */
export async function encryptPush(
  plaintext: Uint8Array,
  device: { p256dh: string; auth: string },
  fixed?: Ephemeral,
): Promise<Uint8Array<ArrayBuffer>> {
  const { salt, keys } = fixed ?? (await ephemeral());
  const devicePublic = fromBase64Url(device.p256dh)!;
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const secret = await crypto.subtle.deriveBits(
    { name: "ECDH", public: await importDeviceKey(devicePublic) },
    keys.privateKey,
    256,
  );
  const ikm = await hkdf(fromBase64Url(device.auth)!, secret, concat(utf8("WebPush: info\0"), devicePublic, serverPublic), 32);
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // 0x02 marks the last (and only) record.
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(plaintext, new Uint8Array([2])));
  const header = new Uint8Array(5);
  new DataView(header.buffer).setUint32(0, RECORD_SIZE);
  header[4] = serverPublic.length;
  return concat(salt, header, serverPublic, new Uint8Array(sealed));
}

/** The server's signing key pair, as stored: the public point in base64url, the private key as JWK. */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey(ECDSA, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    publicKey: toBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey)),
    privateKey: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
  };
}

/** The `Authorization` header of a push to `endpoint`: a token bound to that push service. */
export async function vapidAuthorization(endpoint: URL, keys: VapidKeys, now: number): Promise<string> {
  const part = (value: object) => toBase64Url(utf8(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: endpoint.origin,
    exp: Math.floor(now / 1000) + TOKEN_SECONDS,
    sub: VAPID_SUBJECT,
  })}`;
  const key = await crypto.subtle.importKey("jwk", JSON.parse(keys.privateKey), ECDSA, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}
