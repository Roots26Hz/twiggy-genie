import { createHash, randomBytes, randomInt } from "node:crypto";

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export const secretToken = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

// No 0/O or 1/I, so order numbers survive being read aloud.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const orderId = () =>
  `TW${Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`;
