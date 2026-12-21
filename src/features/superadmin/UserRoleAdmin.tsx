import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  UserCog,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_SA_LOCATION_OPTIONS, DEMO_SA_USERS } from '../../lib/demoData';
import { SaLocationOption, SaUser } from './types';
import { StaggerView } from '../../components/StaggerView';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { GlassSelect } from '../../components/GlassSelect';
import {
  CardHeader,
  EmptyBlock,
  Field,
  LoadingBlock,
  Pill,
  card,
  ghostBtn,
  inputClass,
  microLabel,
  when,
} from './SuperAdminUI';

const PAGE_SIZE = 10;

const ROLE_TONE: Record<string, 'mint' | 'rose' | 'amber' | 'slate'> = {
  super_admin: 'mint',
  admin: 'mint',
  parking_manager: 'amber',
  normal_user: 'slate',
};

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Parking Owner',
  parking_manager: 'Manager',
  normal_user: 'Customer',
};

interface UserRoleAdminProps {
  locationFilter: number | null;
}

export function UserRoleAdmin({ locationFilter }: UserRoleAdminProps) {
  const { demoMode } = useDemoSimulation();
  const [realUsers, setUsers] = useState<SaUser[]>([]);
  const [realLocations, setLocations] = useState<SaLocationOption[]>([]);
  const users = demoMode ? DEMO_SA_USERS : realUsers;
  const locations = demoMode ? DEMO_SA_LOCATION_OPTIONS : realLocations;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<SaUser | null>(null);

  const [addForm, setAddForm] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    role: 'parking_manager' as 'admin' | 'parking_manager' | 'normal_user',
    locationId: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ users: SaUser[]; locations: SaLocationOption[] }>(
        '/api/super-admin/users'
      );
      setUsers(data.users);
      setLocations(data.locations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleUsers = useMemo(
    () =>
      users.filter((user) => {
        if (roleFilter !== 'all' && user.role !== roleFilter) return false;
        if (statusFilter !== 'all' && user.status !== statusFilter) return false;
        if (locationFilter && user.locationId !== locationFilter) return false;
        return true;
      }),
    [users, roleFilter, statusFilter, locationFilter]
  );

  // A filter change starts the directory again at page 1.
  useEffect(() => {
    setPage(1);
  }, [roleFilter, statusFilter, locationFilter]);

  const totalPages = Math.max(1, Math.ceil(visibleUsers.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageUsers = visibleUsers.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const rangeStart = visibleUsers.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, visibleUsers.length);

  const addUser = async () => {
    setError(null);
    setNotice(null);
    if (!addForm.fullName.trim() || !addForm.email.trim()) {
      setError('Enter the full name and email address.');
      return;
    }
    if (addForm.password.length < 8) {
      setError('The password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/super-admin/users', {
        method: 'POST',
        body: {
          fullName: addForm.fullName.trim(),
          email: addForm.email.trim(),
          password: addForm.password,
          phone: addForm.phone.trim(),
          role: addForm.role,
          locationId: addForm.locationId ? Number(addForm.locationId) : null,
        },
      });
      setNotice(`${addForm.fullName.trim()} was added as ${ROLE_LABEL[addForm.role]}.`);
      setAddForm({
        fullName: '',
        email: '',
        password: '',
        phone: '',
        role: 'parking_manager',
        locationId: '',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add the user.');
    } finally {
      setBusy(false);
    }
  };

  const updateUser = async (
    user: SaUser,
    changes: { role?: string; status?: string; locationId?: number | null }
  ) => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/super-admin/users/${user.id}`, { method: 'PATCH', body: changes });
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the user.');
    } finally {
      setBusy(false);
    }
  };

  const refreshLane = useRefreshAnimation();

  return (
    <StaggerView className="space-y-4">
      <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#f8fafc]">Users, Owners &amp; Staff</h1>
          <p className="mt-1 text-xs text-[#94a3b8]">
            Add owners, managers and customers directly, set roles and control account access
          </p>
        </div>
        <MorphActionButton
          type="button"
          variant="secondary"
          size="sm"
          label="Refresh"
          actionIcon={Check}
          loading={refreshLane.isRefreshing}
          loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
          onClick={() => void refreshLane.run(() => load())}
        />
      </div>
      <RefreshParkingLane isRefreshing={refreshLane.isRefreshing} />
      </div>

      {error && (
        <div className="rounded-xl border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-4 py-3 text-xs text-[#f43f5e]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#f28c6b]/25 bg-[#f28c6b]/10 px-4 py-3 text-xs text-[#f28c6b]">
          {notice}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_1.35fr]">
        {/* Add user card */}
        <section className={card}>
          <CardHeader
            title="Add user or staff"
            subtitle="The account is created in the database right away"
            right={<UserPlus className="h-4 w-4 text-[#f28c6b]" />}
          />
          <div className="space-y-3 p-5">
            <Field label="Full name">
              <input
                className={inputClass}
                value={addForm.fullName}
                onChange={(e) => setAddForm({ ...addForm, fullName: e.target.value })}
                placeholder="Priya Nair"
              />
            </Field>
            <Field label="Email address">
              <input
                className={inputClass}
                type="email"
                value={addForm.email}
                onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                placeholder="priya@example.com"
              />
            </Field>
            <Field label="Password" hint="Minimum 8 characters. Share it with the user yourself.">
              <input
                className={inputClass}
                type="password"
                value={addForm.password}
                onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
                placeholder="••••••••"
              />
            </Field>
            <Field label="Phone" hint="Optional">
              <input
                className={inputClass}
                value={addForm.phone}
                onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                placeholder="+91 98200 00000"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Role">
                <GlassSelect
                  aria-label="New user role"
                  className="w-full text-xs"
                  value={addForm.role}
                  onChange={(e) =>
                    setAddForm({
                      ...addForm,
                      role: e.target.value as 'admin' | 'parking_manager' | 'normal_user',
                    })
                  }
                >
                  <option value="parking_manager">Parking Manager</option>
                  <option value="admin">Parking Owner</option>
                  <option value="normal_user">Customer</option>
                </GlassSelect>
              </Field>
              <Field label="Location">
                <GlassSelect
                  aria-label="New user location"
                  className="w-full text-xs"
                  value={addForm.locationId}
                  onChange={(e) => setAddForm({ ...addForm, locationId: e.target.value })}
                >
                  <option value="">Unassigned</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </GlassSelect>
              </Field>
            </div>
            <MorphActionButton
              type="button"
              variant="primary"
              size="sm"
              label="Add"
              actionIcon={UserPlus}
              loading={busy}
              onClick={(event) => {
                event.preventDefault();
                void addUser();
              }}
              className="w-full rounded-lg px-4 py-2"
            />
          </div>
        </section>

        {/* Direct add guidance */}
        <section className={card}>
          <CardHeader
            title="Direct account creation"
            subtitle="No email invite is sent"
            right={<Pill tone="mint">Active accounts</Pill>}
          />
          <div className="space-y-3 p-5">
            <p className="text-[11.5px] leading-relaxed text-[#94a3b8]">
              Every account you add here is active at once and can sign in with the email and
              password you set. The user appears in the directory below without any pending step.
            </p>
            <ul className="space-y-2 text-[11px] text-[#64748b]">
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f28c6b]" />
                The password is stored as a one-way hash. You cannot read it back.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f28c6b]" />
                A manager gets the location you pick. Owners and customers can stay unassigned.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f28c6b]" />
                You can change the role, location or status from the directory at any time.
              </li>
            </ul>
          </div>
        </section>
      </div>

      {/* Directory */}
      <section className={`${card} overflow-hidden`}>
        <CardHeader
          title="All users & staff directory"
          subtitle="Change a role, reassign a location or suspend an account"
          right={
            <div className="flex flex-wrap items-center gap-2">
              <GlassSelect
                aria-label="Filter directory by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="h-8 min-w-[125px] text-[11px]"
              >
                <option value="all">All roles</option>
                <option value="normal_user">Customers</option>
                <option value="parking_manager">Managers</option>
                <option value="admin">Owners</option>
                <option value="super_admin">Super Admin</option>
              </GlassSelect>
              <GlassSelect
                aria-label="Filter directory by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 min-w-[125px] text-[11px]"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </GlassSelect>
            </div>
          }
        />
        {loading ? (
          <LoadingBlock />
        ) : visibleUsers.length === 0 ? (
          <EmptyBlock icon={UserCog} title="No users match these filters" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-[#64748b]">
                    <th className="px-5 py-2.5 font-medium">Name</th>
                    <th className="px-3 py-2.5 font-medium">Role</th>
                    <th className="px-3 py-2.5 font-medium">Location</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Joined</th>
                    <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageUsers.map((user) => (
                    <tr
                      key={user.id}
                      className="border-b border-white/[0.04] text-xs last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-white">{user.fullName}</div>
                        <div className="text-[10px] text-[#64748b]">{user.email}</div>
                      </td>
                      <td className="px-3 py-3">
                        <Pill tone={ROLE_TONE[user.role] ?? 'slate'}>
                          {ROLE_LABEL[user.role] ?? user.role}
                        </Pill>
                      </td>
                      <td className="px-3 py-3 text-[#cbd5e1]">{user.locationName ?? '—'}</td>
                      <td className="px-3 py-3">
                        <Pill tone={user.status === 'active' ? 'mint' : 'rose'}>{user.status}</Pill>
                      </td>
                      <td className="px-3 py-3 text-[10px] text-[#64748b]">
                        {when(user.createdAt)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing(user)}
                            className="flex items-center gap-1 rounded-md border border-white/[0.08] px-2 py-1 text-[10px] text-[#cbd5e1] hover:text-[#f28c6b]"
                          >
                            <UserCog className="h-3 w-3" /> Manage
                          </button>
                          <button
                            type="button"
                            disabled={busy || user.role === 'super_admin'}
                            onClick={() =>
                              void updateUser(user, {
                                status: user.status === 'active' ? 'suspended' : 'active',
                              })
                            }
                            className={`flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.08] disabled:opacity-40 ${
                              user.status === 'active'
                                ? 'text-[#94a3b8] hover:text-[#f43f5e]'
                                : 'text-[#f28c6b]'
                            }`}
                            title={
                              user.status === 'active' ? 'Suspend account' : 'Reactivate account'
                            }
                          >
                            {user.status === 'active' ? (
                              <Ban className="h-3 w-3" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] px-5 py-3">
              <span className="text-[10px] text-[#64748b]">
                Showing {rangeStart}–{rangeEnd} of {visibleUsers.length} records
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={ghostBtn}
                  disabled={currentPage <= 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Previous
                </button>
                <span className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  className={ghostBtn}
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Manage drawer */}
      {editing && (
        <div className="slotix-drawer-backdrop fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div className="slotix-drawer-panel flex h-full w-full max-w-sm flex-col border-l border-white/[0.08] bg-[#1a1e28]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-white">{editing.fullName}</h3>
                <p className="text-[11px] text-[#64748b]">{editing.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[#64748b] hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ManageUserForm user={editing} locations={locations} busy={busy} onSave={updateUser} />
          </div>
        </div>
      )}
    </StaggerView>
  );
}

function ManageUserForm({
  user,
  locations,
  busy,
  onSave,
}: {
  user: SaUser;
  locations: SaLocationOption[];
  busy: boolean;
  onSave: (
    user: SaUser,
    changes: { role?: string; status?: string; locationId?: number | null }
  ) => Promise<void>;
}) {
  const [role, setRole] = useState(user.role);
  const [status, setStatus] = useState(user.status);
  const [locationId, setLocationId] = useState(user.locationId ? String(user.locationId) : '');
  const protectedOwner = user.role === 'super_admin';

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 space-y-3 p-5">
        <Field label="Role">
          <GlassSelect
            aria-label="Edit user role"
            className="w-full text-xs"
            value={role}
            disabled={protectedOwner}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="normal_user">Customer</option>
            <option value="parking_manager">Parking Manager</option>
            <option value="admin">Parking Owner</option>
            <option value="super_admin">Super Admin</option>
          </GlassSelect>
        </Field>
        <Field label="Assigned location">
          <GlassSelect
            aria-label="Edit assigned location"
            className="w-full text-xs"
            value={locationId}
            disabled={protectedOwner}
            onChange={(e) => setLocationId(e.target.value)}
          >
            <option value="">Unassigned</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </GlassSelect>
        </Field>
        <Field label="Account status">
          <GlassSelect
            aria-label="Edit account status"
            className="w-full text-xs"
            value={status}
            disabled={protectedOwner}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </GlassSelect>
        </Field>
        <div className="flex items-start gap-2 rounded-xl border border-white/[0.08] bg-[#1a1e28] p-3">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f28c6b]" />
          <p className="text-[10px] leading-relaxed text-[#64748b]">
            Role and status changes take effect on the next request. A suspended account cannot sign
            in or use the API.
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] p-4">
        <span className={microLabel}>Audit logged</span>
        <MorphActionButton
          type="button"
          variant="primary"
          size="sm"
          label="Save changes"
          actionIcon={ShieldCheck}
          loading={busy}
          disabled={busy || protectedOwner}
          onClick={(event) => {
            event.preventDefault();
            void onSave(user, {
              role,
              status,
              locationId: locationId ? Number(locationId) : null,
            });
          }}
          className="rounded-lg px-4 py-2"
        />
      </div>
    </div>
  );
}
