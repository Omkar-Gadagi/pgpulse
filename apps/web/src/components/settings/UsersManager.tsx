// Admin-only user management: list, add, change role, remove.
// The server enforces every rule (admin-only, can't remove yourself, can't
// remove or demote the last admin); the UI just mirrors them.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle, Trash2, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useAuth } from '@/hooks/useAuth'
import { api, ApiError, errorMessage } from '@/lib/api'
import { formatSince } from '@/lib/format'
import type { Role, User } from '@/lib/types'

export function UsersManager() {
  const { user: me } = useAuth()
  const [users, setUsers] = useState<User[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<User | null>(null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('viewer')
  const [adding, setAdding] = useState(false)
  const [addErrors, setAddErrors] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      setUsers((await api.users()).users)
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const adminCount = users?.filter((u) => u.role === 'admin').length ?? 0

  async function addUser(event: FormEvent) {
    event.preventDefault()
    setAdding(true)
    setAddErrors({})
    try {
      await api.createUser({ email: email.trim(), password, role })
      setEmail('')
      setPassword('')
      setRole('viewer')
      await load()
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) {
        setAddErrors(Object.fromEntries(err.fields.map((f) => [f.path, f.message])))
      } else {
        setAddErrors({ form: errorMessage(err) })
      }
    } finally {
      setAdding(false)
    }
  }

  async function changeRole(user: User, next: Role) {
    try {
      await api.updateUserRole(user.id, next)
      await load()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-sm text-critical">
          {error}
        </p>
      )}

      {users === null ? (
        <Skeleton className="h-28" />
      ) : (
        <Table aria-label="Users">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="text-right">Last sign-in</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => {
              const isMe = u.id === me?.id
              const lastAdmin = u.role === 'admin' && adminCount <= 1
              return (
                <TableRow key={u.id}>
                  <TableCell className="text-sm">
                    {u.email} {isMe && <span className="text-xs text-muted-foreground">(you)</span>}
                  </TableCell>
                  <TableCell>
                    <Select value={u.role} onValueChange={(v) => changeRole(u, v as Role)} disabled={lastAdmin}>
                      <SelectTrigger size="sm" className="w-28" aria-label={`Role of ${u.email}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="viewer">Viewer</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="tabular text-right text-xs text-muted-foreground">{formatSince(u.lastLoginAt)}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={isMe || lastAdmin}
                      aria-label={`Remove ${u.email}`}
                      title={isMe ? "You can't remove yourself" : lastAdmin ? "Can't remove the last admin" : undefined}
                      onClick={() => setRemoving(u)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}

      <form onSubmit={addUser} className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[1fr_1fr_120px_auto]" noValidate aria-label="Add user">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-user-email">Email</Label>
          <Input id="new-user-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={addErrors.email ? true : undefined} />
          {addErrors.email && <p className="text-xs text-critical">{addErrors.email}</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-user-password">Initial password</Label>
          <Input
            id="new-user-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={addErrors.password ? true : undefined}
          />
          <p className={addErrors.password ? 'text-xs text-critical' : 'text-xs text-muted-foreground'}>
            {addErrors.password ?? 'At least 12 characters; they can change it in Settings.'}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-user-role">Role</Label>
          <Select value={role} onValueChange={(v) => setRole(v as Role)}>
            <SelectTrigger id="new-user-role" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="viewer">Viewer</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" className="sm:mt-6" disabled={adding || !email || !password}>
          {adding ? <LoaderCircle aria-hidden className="animate-spin" /> : <UserPlus aria-hidden />}
          Add user
        </Button>
        {addErrors.form && (
          <p role="alert" className="text-sm text-critical sm:col-span-4">
            {addErrors.form}
          </p>
        )}
      </form>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.email}?`}
        description="They are signed out immediately and can no longer log in."
        confirmLabel="Remove user"
        onConfirm={async () => {
          if (!removing) return
          await api.deleteUser(removing.id)
          setRemoving(null)
          await load()
        }}
      />
    </div>
  )
}
