import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import type { Request, Response, NextFunction } from 'express';
import { removeTemporaryDirectory } from './test-cleanup.js';

const originalDirectory = process.cwd();
const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'freedive-public-demo-test-'));
const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  PUBLIC_DEMO_MODE: process.env.PUBLIC_DEMO_MODE,
  PUBLIC_DEMO_INSTANCE_KEY: process.env.PUBLIC_DEMO_INSTANCE_KEY,
  ALLOW_DEMO_LOGIN: process.env.ALLOW_DEMO_LOGIN,
  DATA_DIR: process.env.DATA_DIR,
};

process.chdir(temporaryDirectory);
process.env.NODE_ENV = 'production';
process.env.PUBLIC_DEMO_MODE = 'true';
process.env.PUBLIC_DEMO_INSTANCE_KEY = 'public-demo-test-key-with-at-least-32-bytes';
process.env.ALLOW_DEMO_LOGIN = 'false';
process.env.DATA_DIR = path.join(temporaryDirectory, 'data');

const [{ db, initializeDatabase }, { initializePublicDemoDatabase }, { requireAuth }] = await Promise.all([
  import('../server/db.js'),
  import('../server/public-demo.js'),
  import('../server/auth.js'),
]);
initializeDatabase();

after(async () => {
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();
  process.chdir(originalDirectory);
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await removeTemporaryDirectory(temporaryDirectory);
});

test('public demo refuses to seed over existing operational data', () => {
  db.prepare(`
    INSERT INTO students (id, first_name, last_name, email, created_at, updated_at)
    VALUES ('existing', 'Existing', 'Record', 'existing@example.test', ?, ?)
  `).run(new Date().toISOString(), new Date().toISOString());

  assert.throws(() => initializePublicDemoDatabase(), /fresh, empty operations database/);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count, 0);
  db.prepare('DELETE FROM students WHERE id = ?').run('existing');
});

test('fresh public demo seeds synthetic records and grants only its verified guest session', () => {
  initializePublicDemoDatabase();
  const studentCount = (db.prepare('SELECT COUNT(*) AS count FROM students').get() as { count: number }).count;
  assert.ok(studentCount > 0);

  const req = { headers: {}, cookies: {} } as unknown as Request;
  let nextCalled = false;
  let statusCode = 200;
  const res = { status(code: number) { statusCode = code; return this; }, json() { return this; } } as unknown as Response;
  requireAuth(req, res, (() => { nextCalled = true; }) as NextFunction);

  assert.equal(nextCalled, true);
  assert.equal(statusCode, 200);
  assert.equal(req.user?.role, 'owner');
  assert.equal(req.user?.email, 'owner@freedivedahab.com');
});

test('public demo refuses to reopen its database with a different instance key', () => {
  const correctKey = process.env.PUBLIC_DEMO_INSTANCE_KEY;
  process.env.PUBLIC_DEMO_INSTANCE_KEY = 'a-different-key-that-is-also-long-enough';
  assert.throws(() => initializePublicDemoDatabase(), /not sealed for this public demo instance/);
  process.env.PUBLIC_DEMO_INSTANCE_KEY = correctKey;
});
