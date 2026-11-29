import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../../src/lib/password.js';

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
  assert.match(hash, /^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.ok(!hash.includes('visible-password-xyz'));
});

test('malformed or foreign hashes are rejected, not thrown', async () => {
  assert.equal(await verifyPassword('x', 'not-a-hash'), false);
  assert.equal(await verifyPassword('x', '$2b$10$bcryptstylehash'), false);
  assert.equal(await verifyPassword('x', ''), false);
});
