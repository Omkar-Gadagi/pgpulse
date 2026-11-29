// Password hashing with Node's built-in scrypt: a memory-hard key derivation
// function (like bcrypt/argon2) with no native add-on to install.
//
// Stored format: scrypt$N$r$p$<salt base64>$<hash base64>
// Keeping the parameters in the string means they can be raised later
// without breaking existing hashes.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

const N = 2 ** 15; // CPU/memory cost (~32 MiB per hash)
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEM = 64 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH, { N, r: R, p: P, maxmem: MAX_MEM });
  return ['scrypt', N, R, P, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: MAX_MEM,
  });
  // Constant-time comparison: no early exit that leaks how many bytes matched
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// A real hash of a random password, used when the email doesn't exist so a
// failed login takes the same time whether or not the account is real.
let dummyHash = null;
export async function getDummyHash() {
  dummyHash ??= await hashPassword(randomBytes(16).toString('hex'));
  return dummyHash;
}
