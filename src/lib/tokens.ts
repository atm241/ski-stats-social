import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** 256-bit random token for cookies and sign-in links. */
export const newToken = () => randomBytes(32).toString("base64url");

/** 96-bit unguessable code for revocable /s/<code> replay share links. */
export const newShareCode = () => randomBytes(12).toString("base64url");

/** Tokens are stored hashed so a database leak can't be replayed as sessions or links. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const ADDRESS_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i confusion
export const UPLOAD_TOKEN_LENGTH = 12;

/** Local part for a user's upload address; ~59 bits, typed rarely so kept readable. */
export function newUploadToken() {
  return readableCode(UPLOAD_TOKEN_LENGTH);
}

function readableCode(length: number) {
  let s = "";
  for (let i = 0; i < length; i++) s += ADDRESS_ALPHABET[randomInt(ADDRESS_ALPHABET.length)];
  return s;
}

/** The short code a watch shows while it waits to be connected to an account. */
export const newWatchCode = () => readableCode(6);

export function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
