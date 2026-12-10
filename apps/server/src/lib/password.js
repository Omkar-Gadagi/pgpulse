// Password hashing with Node's built-in scrypt: a memory-hard key derivation
// function (like bcrypt/argon2) with no native add-on to install.
//
// Stored format: scrypt$N$r$p$<salt base64>$<hash base64>
// Keeping the parameters in the string means they can be raised later
// without breaking existing hashes.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

// OWASP's scrypt baseline: N=2^15, r=8, p=3 (32 MiB, about 3x the work of p=1).
// Hashes made with older settings still verify and are upgraded at the next login.
const N = 2 ** 15; // CPU/memory cost (~32 MiB per hash)
const R = 8;
const P = 3;
const KEY_LENGTH = 64;
const MAX_MEM = 64 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;

/**
 * Passwords printed in .env.example and the README. Anyone can read them, so an
 * account that still uses one is asked to change it, and nobody can choose one.
 */
const PUBLIC_PASSWORDS = new Set(['change-me-admin-password']);
export const isPublicPassword = (password) => PUBLIC_PASSWORDS.has(password);
export const PUBLIC_PASSWORD_MESSAGE = 'This password is published in .env.example. Choose another one';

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

/** True when a stored hash was made with weaker settings than today's. */
export function needsRehash(stored) {
  const parts = String(stored).split('$');
  return parts.length !== 6 || parts[0] !== 'scrypt' || Number(parts[1]) < N || Number(parts[2]) < R || Number(parts[3]) < P;
}

// A real hash of a random password, used when the email doesn't exist so a
// failed login takes the same time whether or not the account is real.
let dummyHash = null;
export async function getDummyHash() {
  dummyHash ??= await hashPassword(randomBytes(16).toString('hex'));
  return dummyHash;
}
