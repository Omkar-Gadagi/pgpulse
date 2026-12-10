// User management (admin only).
//
//   GET    /api/users
//   POST   /api/users        { email, password, role }
//   PATCH  /api/users/:id    { role }
//   DELETE /api/users/:id
//
// Guard rails: you can't delete yourself, and the last admin can't be
// demoted or deleted, so the instance can never lock itself out.
import { Router } from 'express';
import { z } from 'zod';
import { ROLES, changeUserKeepingAnAdmin, createUser, deleteUserSessions, findUserByEmail, listUsers, toPublicUser } from '../lib/auth.js';
import { requireRole, validate } from '../lib/middleware.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, PUBLIC_PASSWORD_MESSAGE, isPublicPassword } from '../lib/password.js';

export const usersRouter = Router();
usersRouter.use('/users', requireRole('admin'));

const idParams = z.object({ id: z.string().regex(/^\d{1,18}$/, 'Invalid id') });

const createSchema = z.object({
  email: z.email('Enter a valid email address').max(254),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    .max(MAX_PASSWORD_LENGTH)
    .refine((p) => !isPublicPassword(p), PUBLIC_PASSWORD_MESSAGE),
  role: z.enum(ROLES),
});

const updateSchema = z.object({ role: z.enum(ROLES) });

const duplicateEmail = (res) =>
  res.status(409).json({ error: 'A user with this email already exists', fields: [{ path: 'email', message: 'Already exists' }] });

usersRouter.get('/users', async (_req, res) => {
  res.json({ users: await listUsers() });
});

usersRouter.post('/users', validate(createSchema), async (req, res) => {
  const { email, password, role } = req.valid.body;
  if (await findUserByEmail(email)) return duplicateEmail(res);
  try {
    const user = await createUser({ email, password, role });
    res.status(201).json({ user: toPublicUser(user) });
  } catch (err) {
    // Two requests can both pass the check above; the unique index decides (23505)
    if (err.code === '23505') return duplicateEmail(res);
    throw err;
  }
});

usersRouter.patch('/users/:id', validate(idParams, 'params'), validate(updateSchema), async (req, res) => {
  const { id } = req.valid.params;
  const { role } = req.valid.body;
  const { outcome, result } = await changeUserKeepingAnAdmin(id, { removesAdmin: role !== 'admin' }, async (client) => {
    const { rows } = await client.query('UPDATE users SET role = $2 WHERE id = $1 RETURNING *', [id, role]);
    return rows[0];
  });
  if (outcome === 'not_found') return res.status(404).json({ error: 'User not found' });
  if (outcome === 'last_admin') return res.status(409).json({ error: 'Cannot demote the last admin' });
  res.json({ user: toPublicUser(result) });
});

usersRouter.delete('/users/:id', validate(idParams, 'params'), async (req, res) => {
  const { id } = req.valid.params;
  if (id === String(req.user.id)) {
    return res.status(409).json({ error: 'You cannot delete your own account' });
  }
  // Sessions go with the user (ON DELETE CASCADE), in the same transaction
  const { outcome } = await changeUserKeepingAnAdmin(id, { removesAdmin: true }, (client) =>
    client.query('DELETE FROM users WHERE id = $1', [id]),
  );
  if (outcome === 'not_found') return res.status(404).json({ error: 'User not found' });
  if (outcome === 'last_admin') return res.status(409).json({ error: 'Cannot delete the last admin' });
  await deleteUserSessions(id); // closes their open sockets
  res.status(204).end();
});
