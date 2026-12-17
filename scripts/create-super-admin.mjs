/**
 * Create or promote a Super Admin / Platform Owner account.
 *
 * Usage:
 *   node scripts/create-super-admin.mjs owner@example.com "StrongPass123" "Owner Name"
 *
 * Uses the same local password sign-in store as the app (scrypt hash in
 * local_credentials) and sets profiles.role = 'super_admin'.
 */
import 'dotenv/config';
import { randomBytes, randomUUID, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;

const [emailArg, passwordArg, nameArg] = process.argv.slice(2);
const email = String(emailArg || '').trim().toLowerCase();
const password = String(passwordArg || '');
const fullName = String(nameArg || '').trim() || email.split('@')[0] || 'Platform Owner';

if (!email || !password) {
  console.error('Usage: node scripts/create-super-admin.mjs <email> <password> [full name]');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Password must be at least 8 characters long.');
  process.exit(1);
}

async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(value, salt, KEY_LENGTH);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

const sslEnabled = ['true', '1', 'require'].includes(
  String(process.env.SQL_SSL || '').trim().toLowerCase()
);

const pool = process.env.DATABASE_URL
  ? new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
    })
  : new pg.Pool({
      host: process.env.SQL_HOST,
      port: Number(process.env.SQL_PORT || 5432),
      database: process.env.SQL_DB_NAME,
      user: process.env.SQL_ADMIN_USER || process.env.SQL_USER,
      password: process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD,
      ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
    });

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const existing = await client.query('SELECT id FROM profiles WHERE email = $1 LIMIT 1', [email]);
  let profileId;
  if (existing.rows.length > 0) {
    profileId = existing.rows[0].id;
    await client.query(
      `UPDATE profiles
          SET role = 'super_admin', status = 'active', full_name = $2, updated_at = now()
        WHERE id = $1`,
      [profileId, fullName]
    );
    console.log(`Promoted existing account #${profileId} (${email}) to super_admin.`);
  } else {
    const inserted = await client.query(
      `INSERT INTO profiles (uid, email, full_name, phone, role, status)
       VALUES ($1, $2, $3, '', 'super_admin', 'active')
       RETURNING id`,
      [`local_${randomUUID()}`, email, fullName]
    );
    profileId = inserted.rows[0].id;
    console.log(`Created super_admin profile #${profileId} (${email}).`);
  }

  const passwordHash = await hashPassword(password);
  await client.query(
    `INSERT INTO local_credentials (profile_id, email, username, password_hash)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (profile_id)
       DO UPDATE SET email = EXCLUDED.email, username = EXCLUDED.username,
                     password_hash = EXCLUDED.password_hash, updated_at = now()`,
    [profileId, email, email.split('@')[0], passwordHash]
  );
  await client.query('COMMIT');

  console.log('Done. Sign in at #super-admin with this email and password.');
  console.log('Note: LOCAL_AUTH_ENABLED=true must be set on the server for password sign-in.');
} catch (error) {
  await client.query('ROLLBACK');
  console.error('Failed:', error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
