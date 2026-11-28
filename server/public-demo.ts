import crypto from 'crypto';
import { db } from './db.js';
import { seedInitialData } from './seed.js';
import { activatePublicDemoAccess } from './auth.js';

const DEMO_METADATA_TABLE = 'public_demo_metadata';
const DEMO_MARKER_KEY = 'instance_key_sha256';

/**
 * Seeds a brand-new demo database and then unlocks the demo-only guest role.
 * The marker is isolated from settings APIs and bound to a Render-generated
 * secret so an ordinary ERP database cannot be opened in public demo mode.
 */
export function initializePublicDemoDatabase(): void {
  if (process.env.PUBLIC_DEMO_MODE !== 'true' || process.env.NODE_ENV !== 'production') {
    throw new Error('The public demo must run as its own production service.');
  }
  if (process.env.ALLOW_DEMO_LOGIN === 'true') {
    throw new Error('Passwordless role switching cannot be enabled in the public demo.');
  }
  if (!process.env.DATA_DIR) {
    throw new Error('The public demo requires a dedicated DATA_DIR.');
  }

  // DEMO_INSTANCE_KEY avoids Vercel's PUBLIC_ framework prefix, which is
  // reserved for values intentionally exposed to browser builds.
  const instanceKey = process.env.DEMO_INSTANCE_KEY || process.env.PUBLIC_DEMO_INSTANCE_KEY;
  if (!instanceKey || Buffer.byteLength(instanceKey, 'utf8') < 32) {
    throw new Error('The public demo requires a generated instance key.');
  }
  const expectedHash = crypto.createHash('sha256').update(instanceKey).digest();
  const metadataExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
  ).get(DEMO_METADATA_TABLE);

  if (metadataExists) {
    const metadata = db.prepare(
      `SELECT value FROM ${DEMO_METADATA_TABLE} WHERE key = ?`,
    ).get(DEMO_MARKER_KEY) as { value?: string } | undefined;
    const storedHash = metadata?.value ? Buffer.from(metadata.value, 'hex') : Buffer.alloc(0);
    if (storedHash.length !== expectedHash.length || !crypto.timingSafeEqual(storedHash, expectedHash)) {
      throw new Error('The database is not sealed for this public demo instance.');
    }
  } else {
    assertOperationalTablesAreEmpty();
    db.transaction(() => {
      seedInitialData();
      db.exec(`
        CREATE TABLE ${DEMO_METADATA_TABLE} (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);
      db.prepare(`INSERT INTO ${DEMO_METADATA_TABLE} (key, value) VALUES (?, ?)`)
        .run(DEMO_MARKER_KEY, expectedHash.toString('hex'));
    })();
  }

  const owner = db.prepare(`
    SELECT id, email, full_name, role, is_active, phone, languages, certifications
    FROM users
    WHERE role = 'owner' AND is_active = 1
    ORDER BY id
    LIMIT 1
  `).get() as {
    id: string;
    email: string;
    full_name: string;
    role: 'owner';
    is_active: number;
    phone?: string;
    languages?: string;
    certifications?: string;
  } | undefined;

  if (!owner) {
    throw new Error('The public demo seed did not create an active demo owner.');
  }
  activatePublicDemoAccess(owner);
}

function assertOperationalTablesAreEmpty(): void {
  // initializeDatabase creates only default preferences and the public catalog.
  const allowedSeedTables = new Set(['settings', 'pos_catalog_items']);
  const tables = db.prepare(`
    SELECT name
    FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
  `).all() as Array<{ name: string }>;

  for (const { name } of tables) {
    if (allowedSeedTables.has(name)) continue;
    const hasRows = db.prepare(`SELECT 1 FROM "${name.replaceAll('"', '""')}" LIMIT 1`).get();
    if (hasRows) {
      throw new Error('Public demo mode requires a fresh, empty operations database.');
    }
  }
}
