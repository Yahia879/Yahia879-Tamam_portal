import { pbkdf2Sync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummyHash = `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;

function deriveKey(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, options, (error, hash) => {
      if (error) reject(error);
      else resolve(hash);
    });
  });
}

export async function createPasswordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = await deriveKey(password, salt);
  return `scrypt:${salt}:${hash.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  passwordHash: string | null | undefined
) {
  const isModern = /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/i.test(
    passwordHash ?? ""
  );
  const isLegacy = /^[^:]+:[a-f0-9]{128}$/i.test(passwordHash ?? "");
  const [salt, expected] = (isModern || isLegacy ? passwordHash! : dummyHash)
    .replace(/^scrypt:/, "")
    .split(":");
  const actual = isLegacy
    ? pbkdf2Sync(password, salt, 1000, 64, "sha512")
    : await deriveKey(password, salt);
  return (
    (isModern || isLegacy) &&
    timingSafeEqual(actual, Buffer.from(expected, "hex"))
  );
}
