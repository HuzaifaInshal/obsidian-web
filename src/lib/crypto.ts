/**
 * Client-side, zero-knowledge encryption for `.mdenc` notes.
 *
 * Everything in this module runs exclusively in the browser using the native
 * Web Crypto API. Passwords and plaintext never leave the browser and are
 * never logged, stored in localStorage/cookies, or placed in URLs.
 *
 * Format (stored verbatim as the `.mdenc` file in the GitHub repository):
 * {
 *   "v": 1,
 *   "alg": "AES-256-GCM",
 *   "salt": "<base64, 16 random bytes>",
 *   "iv": "<base64, 12 random bytes, fresh for every save>",
 *   "data": "<base64 AES-256-GCM ciphertext + 128-bit auth tag>"
 * }
 *
 * Key derivation: PBKDF2-HMAC-SHA-256, 200,000 iterations, 256-bit AES key.
 */

export const PBKDF2_ITERATIONS = 200_000;
export const ENCRYPTED_PAYLOAD_VERSION = 1;
export const ENCRYPTED_ALGORITHM = "AES-256-GCM" as const;
export const MIN_PASSWORD_LENGTH = 8;

const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BITS = 256;
const GCM_TAG_BYTES = 16;
const GCM_TAG_BITS = 128;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

export interface EncryptedPayload {
  v: typeof ENCRYPTED_PAYLOAD_VERSION;
  alg: typeof ENCRYPTED_ALGORITHM;
  salt: string;
  iv: string;
  data: string;
}

/** Something went wrong with the crypto layer or the payload shape. */
export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CryptoError";
  }
}

/** Wrong password (or tampered ciphertext — GCM cannot tell the two apart). */
export class DecryptionError extends CryptoError {
  constructor(message = "Incorrect password or corrupted encrypted note.") {
    super(message);
    this.name = "DecryptionError";
  }
}

function getCrypto(): Crypto {
  const webCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (!webCrypto?.subtle) {
    throw new CryptoError(
      "The Web Crypto API is unavailable. Open this app over HTTPS (or localhost) in a modern browser.",
    );
  }
  return webCrypto;
}

export function isCryptoAvailable(): boolean {
  return typeof globalThis !== "undefined" && Boolean(globalThis.crypto?.subtle);
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  getCrypto().getRandomValues(bytes);
  return bytes;
}

/** Copy a view into a standalone ArrayBuffer (keeps TypeScript's BufferSource types happy). */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    let part = "";
    for (let i = 0; i < chunk.length; i += 1) {
      part += String.fromCharCode(chunk[i] as number);
    }
    binary += part;
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || value.length === 0) {
    throw new CryptoError("Encrypted payload is missing required data.");
  }
  if (value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) {
    throw new CryptoError("Encrypted payload contains invalid base64 data.");
  }
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    throw new CryptoError("Encrypted payload contains invalid base64 data.");
  }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const subtle = getCrypto().subtle;
  const passwordBytes = new TextEncoder().encode(password);
  const keyMaterial = await subtle.importKey(
    "raw",
    bufferOf(passwordBytes),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: bufferOf(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: KEY_BITS },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypt UTF-8 plaintext with a password. A fresh random 16-byte salt and a
 * fresh random 12-byte IV are generated on every call, so saving the same
 * plaintext twice always produces different ciphertext.
 *
 * @returns the serialized `.mdenc` JSON payload (compact, single line).
 */
export async function encryptText(plaintext: string, password: string): Promise<string> {
  if (typeof plaintext !== "string") {
    throw new CryptoError("Only text can be encrypted.");
  }
  if (!password) {
    throw new CryptoError("A password is required to encrypt this note.");
  }
  if (password.length > 4096) {
    throw new CryptoError("Password is unexpectedly long.");
  }
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(password, salt);
  const plaintextBytes = new TextEncoder().encode(plaintext);
  const ciphertext = await getCrypto().subtle.encrypt(
    { name: "AES-GCM", iv: bufferOf(iv), tagLength: GCM_TAG_BITS },
    key,
    bufferOf(plaintextBytes),
  );
  const payload: EncryptedPayload = {
    v: ENCRYPTED_PAYLOAD_VERSION,
    alg: ENCRYPTED_ALGORITHM,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  };
  return JSON.stringify(payload);
}

/**
 * Check that a parsed value has the exact `.mdenc` envelope shape. This is a
 * structural check only (no decryption).
 */
export function isEncryptedPayload(value: unknown): value is EncryptedPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.v !== ENCRYPTED_PAYLOAD_VERSION) return false;
  if (candidate.alg !== ENCRYPTED_ALGORITHM) return false;
  if (
    typeof candidate.salt !== "string" ||
    typeof candidate.iv !== "string" ||
    typeof candidate.data !== "string"
  ) {
    return false;
  }
  try {
    const salt = base64ToBytes(candidate.salt);
    const iv = base64ToBytes(candidate.iv);
    const data = base64ToBytes(candidate.data);
    return (
      salt.byteLength === SALT_BYTES &&
      iv.byteLength === IV_BYTES &&
      data.byteLength >= GCM_TAG_BYTES
    );
  } catch {
    return false;
  }
}

/** Parse a serialized `.mdenc` payload, throwing a CryptoError when malformed. */
export function parseEncryptedPayload(serialized: string): EncryptedPayload {
  if (typeof serialized !== "string" || serialized.trim().length === 0) {
    throw new CryptoError("This file is empty. It is not a valid encrypted note.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new CryptoError(
      "This file is not a valid encrypted note (expected .mdenc JSON payload).",
    );
  }
  if (!isEncryptedPayload(parsed)) {
    throw new CryptoError(
      "This file is not a valid encrypted note (unsupported .mdenc payload).",
    );
  }
  return parsed;
}

/**
 * Decrypt a serialized `.mdenc` payload entirely in memory.
 *
 * @throws {CryptoError} when the payload is malformed or Web Crypto is missing
 * @throws {DecryptionError} when the password is wrong or the data was tampered with
 */
export async function decryptText(serialized: string, password: string): Promise<string> {
  const payload = parseEncryptedPayload(serialized);
  if (!password) {
    throw new DecryptionError("Enter the note password to decrypt it.");
  }
  if (password.length > 4096) {
    throw new DecryptionError("Incorrect password or corrupted encrypted note.");
  }
  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.data);
  const key = await deriveKey(password, salt);
  let plaintextBuffer: ArrayBuffer;
  try {
    plaintextBuffer = await getCrypto().subtle.decrypt(
      { name: "AES-GCM", iv: bufferOf(iv), tagLength: GCM_TAG_BITS },
      key,
      bufferOf(ciphertext),
    );
  } catch {
    // AES-GCM authentication failed: wrong password or modified ciphertext.
    throw new DecryptionError("Incorrect password or corrupted encrypted note.");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintextBuffer);
  } catch {
    throw new CryptoError("Decrypted content is not valid UTF-8 text.");
  }
}

/** True when a string (possibly with surrounding whitespace) is a valid `.mdenc` payload. */
export function looksLikeEncryptedPayload(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return false;
  try {
    return isEncryptedPayload(JSON.parse(trimmed));
  } catch {
    return false;
  }
}

/** Friendly error text for any thrown crypto error. */
export function cryptoErrorMessage(error: unknown): string {
  if (error instanceof DecryptionError || error instanceof CryptoError) {
    return error.message;
  }
  if (error instanceof Error && error.name === "OperationError") {
    return "Incorrect password or corrupted encrypted note.";
  }
  return "Encryption failed in this browser. Check that Web Crypto is available and try again.";
}
