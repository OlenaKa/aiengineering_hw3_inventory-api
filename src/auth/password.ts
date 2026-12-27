import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";

// Stored as `scrypt$<N>$<r>$<p>$<salt base64>$<key base64>`, so the cost
// parameters can be raised later without breaking existing hashes.
const ALGORITHM = "scrypt";
const COST = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function scrypt(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(password, salt, KEY_LENGTH, COST);
  return [
    ALGORITHM,
    COST.N,
    COST.r,
    COST.p,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const [algorithm, n, r, p, salt, key] = storedHash.split("$");
  if (algorithm !== ALGORITHM || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scrypt(
    password,
    Buffer.from(salt, "base64"),
    expected.length,
    { N: Number(n), r: Number(r), p: Number(p) },
  );
  return timingSafeEqual(actual, expected);
}

// Computed once up front, so even the first unknown-email login is not faster
// than a known one by the cost of hashing.
const dummyHash = hashPassword(randomBytes(32).toString("base64"));

/**
 * Does the same work as `verifyPassword` against a hash no password matches.
 * Used for an unknown email, so that login takes as long as for a known one.
 */
export async function verifyDummyPassword(password: string): Promise<void> {
  await verifyPassword(password, await dummyHash);
}
