import React, { useEffect } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { AppRole } from '../types/slotix';
import { ROLE_HOME_NAV } from '../lib/roleAccess';
import { SurfaceCard } from './ui/SlotixUI';
import type { ShellNavId } from './AppShell';

interface RoleGuardProps {
  /** The signed-in account's effective role. */
  role: AppRole;
  /** The only roles that may render the wrapped pages. */
  allowedRoles: AppRole[];
  /** Sends a blocked role back to its own dashboard. */
  onDenied: (home: ShellNavId) => void;
  children: React.ReactNode;
}

/**
 * Frontend route guard. A role that is not allowed never mounts the wrapped
 * pages: it is sent to its own dashboard instead of seeing a locked screen.
 * The server enforces the same boundary again on every /api request.
 */
export function RoleGuard({ role, allowedRoles, onDenied, children }: RoleGuardProps) {
  const allowed = allowedRoles.includes(role);

  useEffect(() => {
    if (!allowed) onDenied(ROLE_HOME_NAV[role] ?? 'my_parking');
  }, [allowed, role, onDenied]);

  if (allowed) return <>{children}</>;

  return (
    <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
      <SurfaceCard className="max-w-md p-6 text-center space-y-3">
        <ShieldCheck className="w-8 h-8 text-[#e07a5f] mx-auto" />
        <h2 className="text-base font-bold text-[#f8fafc]">Taking you to your dashboard</h2>
        <p className="text-xs text-[#94a3b8]">
          This area belongs to another account role. Redirecting you to your own workspace.
        </p>
      </SurfaceCard>
    </div>
  );
}

export default RoleGuard;
