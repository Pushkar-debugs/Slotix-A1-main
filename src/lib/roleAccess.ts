import type { AppRole } from '../types/slotix';
import type { ShellNavId } from '../components/AppShell';

/** The three workspace sections in the sidebar. */
export type RoleSection = 'customer' | 'manager' | 'admin';

/** One role owns exactly one sidebar section. */
export const ROLE_SECTION: Record<AppRole, RoleSection> = {
  normal_user: 'customer',
  parking_manager: 'manager',
  admin: 'admin',
  super_admin: 'admin',
};

/** The landing page a role is sent to after sign-in. */
export const ROLE_HOME_NAV: Record<AppRole, ShellNavId> = {
  normal_user: 'discover',
  parking_manager: 'manager',
  admin: 'admin_management',
  super_admin: 'admin_management',
};

/** The URL hash for each role home. */
export const ROLE_HOME_HASH: Record<AppRole, string> = {
  normal_user: '#discover',
  parking_manager: '#manager/dashboard',
  admin: '#admin/dashboard',
  super_admin: '#super-admin/dashboard',
};

/** Maps a sidebar destination to the section that owns it. */
export function navSection(id: ShellNavId): RoleSection {
  if (id === 'manager' || id.startsWith('manager_')) return 'manager';
  if (id.startsWith('admin_')) return 'admin';
  return 'customer';
}

/** True only when the role owns the destination's section. */
export function canAccessNav(role: AppRole, id: ShellNavId): boolean {
  return navSection(id) === ROLE_SECTION[role];
}
