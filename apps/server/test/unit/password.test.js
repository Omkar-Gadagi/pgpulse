import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, needsRehash, verifyPassword } from '../../src/lib/password.js';

test('a hash verifies with the right password only', async () => {
  const hash = await hashPassword('correct horse battery staple');
  assert.equal(await verifyPassword('correct horse battery staple', hash), true);
  assert.equal(await verifyPassword('correct horse battery stapl', hash), false);
  assert.equal(await verifyPassword('', hash), false);
});

test('hashes are salted: same password, different hash', async () => {
  const [a, b] = await Promise.all([hashPassword('same-password-123'), hashPassword('same-password-123')]);
  assert.notEqual(a, b);
});

test('stored format carries the scrypt parameters and never the password', async () => {
  const hash = await hashPassword('visible-password-xyz');
  assert.match(hash, /^scrypt\$32768\$8\$3\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.ok(!hash.includes('visible-password-xyz'));
});

test('malformed or foreign hashes are rejected, not thrown', async () => {
  assert.equal(await verifyPassword('x', 'not-a-hash'), false);
  assert.equal(await verifyPassword('x', '$2b$10$bcryptstylehash'), false);
  assert.equal(await verifyPassword('x', ''), false);
});

test('hashes made with the old p=1 setting still verify and are flagged for upgrade', async () => {
  // Made by the previous version (N=2^15, r=8, p=1)
  const { scrypt } = await import('node:crypto');
  const salt = Buffer.from('0123456789abcdef');
  const key = await new Promise((ok, fail) => scrypt('old-password-123', salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));
  const old = ['scrypt', 32768, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');
  assert.equal(await verifyPassword('old-password-123', old), true);
  assert.equal(needsRehash(old), true);
  assert.equal(needsRehash(await hashPassword('new-password-123')), false);
});
