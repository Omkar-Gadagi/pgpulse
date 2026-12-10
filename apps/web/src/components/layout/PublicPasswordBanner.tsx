// Shown on every page while the signed-in account still uses a password that is
// printed in .env.example (and so on GitHub): anyone could sign in with it.
import { KeyRound } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'

export function PublicPasswordBanner() {
  const { user } = useAuth()
  if (!user?.mustChangePassword) return null
  return (
    <Alert className="border-warning/40 bg-warning/10" role="alert">
      <KeyRound aria-hidden className="text-warning" />
      <AlertTitle>Your password is the public example password</AlertTitle>
      <AlertDescription>
        It's printed in .env.example, so anyone who can open pgPulse could sign in as you. Change it now.
      </AlertDescription>
      <AlertAction>
        <Button asChild size="sm" variant="outline">
          <Link to="/settings">Change password</Link>
        </Button>
      </AlertAction>
    </Alert>
  )
}
