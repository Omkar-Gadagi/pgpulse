import { useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { api, ApiError, errorMessage } from '@/lib/api'

const MIN_LENGTH = 12

export function ChangePassword() {
  const { passwordChanged } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const tooShort = next.length > 0 && next.length < MIN_LENGTH
  const mismatch = confirm.length > 0 && confirm !== next

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (next.length < MIN_LENGTH || next !== confirm) return
    setSaving(true)
    setMessage(null)
    try {
      await api.changePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      passwordChanged()
      setMessage({ kind: 'ok', text: 'Password changed. Your other sessions were signed out.' })
    } catch (err) {
      const text =
        err instanceof ApiError && err.fieldError('currentPassword')
          ? 'Current password is incorrect'
          : (err instanceof ApiError && err.fieldError('newPassword')) || errorMessage(err)
      setMessage({ kind: 'error', text })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form id="change-password" onSubmit={onSubmit} className="flex max-w-md flex-col gap-3" noValidate aria-label="Change password">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pw-current">Current password</Label>
        <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pw-new">New password</Label>
        <Input
          id="pw-new"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          aria-invalid={tooShort || undefined}
          aria-describedby="pw-new-help"
        />
        <p id="pw-new-help" className={tooShort ? 'text-xs text-critical' : 'text-xs text-muted-foreground'}>
          At least {MIN_LENGTH} characters.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pw-confirm">Confirm new password</Label>
        <Input
          id="pw-confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={mismatch || undefined}
          aria-describedby={mismatch ? 'pw-confirm-error' : undefined}
        />
        {mismatch && <p id="pw-confirm-error" className="text-xs text-critical">Passwords don't match.</p>}
      </div>
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'text-sm text-critical' : 'text-sm text-success'}>
          {message.text}
        </p>
      )}
      <Button type="submit" className="self-start" disabled={saving || !current || next.length < MIN_LENGTH || next !== confirm}>
        {saving && <LoaderCircle aria-hidden className="animate-spin" />}
        Change password
      </Button>
    </form>
  )
}
