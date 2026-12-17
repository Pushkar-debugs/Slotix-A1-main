import { createSlotixApp } from './server.ts';

const app = await createSlotixApp();
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const addr = server.address();
const port = typeof addr === 'string' ? 0 : addr.port;
const base = `http://127.0.0.1:${port}`;

const rand = (n) => Math.random().toString(36).slice(2, 2 + n);
const email = `mgr-${rand(6)}@slotix.test`;
const password = `Pass-${rand(8)}`;

async function fetchText(method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  };
  const r = await fetch(`${base}${path}`, opts);
  const text = await r.text();
  return { status: r.status, text };
}

async function api(token, method, path, body) {
  const { status, text } = await fetchText(method, path, body);
  if (status >= 400) return { status, body: text };
  try {
    return { status, body: JSON.parse(text || 'null') };
  } catch {
    return { status, body: text };
  }
}

// Local sign-up as a Manager.
const reg = await api(null, 'POST', '/api/auth/local/register', {
  fullName: 'Test Manager',
  email,
  password,
  accountType: 'manager',
});
console.log('reg', reg.status, reg.body?.error || reg.body?.profile?.role);

// Sign in and get a session token.
const login = await api(null, 'POST', '/api/auth/local/login', {
  email,
  password,
  accountType: 'manager',
});
console.log('login', login.status, login.body?.error || login.body?.profile?.role, login.body?.token ? 'token:' + login.body.token.slice(0, 18) : 'NO TOKEN');

// /api/me
const me = await api(login.body?.token, 'GET', '/api/me');
console.log('me', me.status, me.body?.error || JSON.stringify({ role: me.body?.profile?.role, effectiveRole: me.body?.effectiveRole, assignedLocations: me.body?.assignedLocations?.length }));

// /api/manager/dashboard (pending location assignment => empty by design).
const dash = await api(login.body?.token, 'GET', '/api/manager/dashboard');
console.log('dashboard', dash.status, dash.body?.error || JSON.stringify({ totalLocations: dash.body?.summary?.totalLocations, locations: dash.body?.locations?.length }));

// /api/cameras and /api/cctv-events (both manager-scoped).
const cams = await api(login.body?.token, 'GET', '/api/cameras');
console.log('cameras', cams.status, cams.body?.error || JSON.stringify({ count: cams.body?.cameras?.length }));

const ev = await api(login.body?.token, 'GET', '/api/cctv-events');
console.log('cctv-events', ev.status, ev.body?.error || JSON.stringify({ count: ev.body?.events?.length }));

// Assign the manager to a live location and re-check the dashboard.
const locs = await api(login.body?.token, 'GET', '/api/admin/locations');
const locId = locs.body?.locations?.[0]?.id ?? 1;
console.log('admin-locations', locs.status, 'locId', locId, locs.body?.locations?.length);

const assign = await api(login.body?.token, 'POST', '/api/admin/managers/assignments', { managerProfileId: me.body?.profile?.id, locationId: locId });
console.log('assign', assign.status, assign.body?.error || assign.body?.assignment);

const dash2 = await api(login.body?.token, 'GET', '/api/manager/dashboard');
console.log('dashboard-after-assign', dash2.status, dash2.body?.error || JSON.stringify({ totalLocations: dash2.body?.summary?.totalLocations, locations: dash2.body?.locations?.length }));

process.exit(0);
