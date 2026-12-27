import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
const db = new Database(config.databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS frequencies (
    channel_id TEXT PRIMARY KEY,
    channel_name TEXT NOT NULL,
    controller_id TEXT,
    claimed_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS controller_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    queued_at INTEGER NOT NULL,
    UNIQUE(channel_id, user_id),
    FOREIGN KEY(channel_id) REFERENCES frequencies(channel_id) ON DELETE CASCADE
  );
`);

export function ensureFrequency(channelId, channelName) {
  db.prepare(`INSERT INTO frequencies(channel_id, channel_name) VALUES(?, ?)
    ON CONFLICT(channel_id) DO UPDATE SET channel_name = excluded.channel_name`).run(channelId, channelName);
}
export function getFrequency(channelId) {
  return db.prepare('SELECT * FROM frequencies WHERE channel_id = ?').get(channelId);
}
export function getAllFrequencies() {
  return db.prepare('SELECT * FROM frequencies ORDER BY channel_name COLLATE NOCASE').all();
}
export function getQueue(channelId) {
  return db.prepare('SELECT user_id, queued_at FROM controller_queue WHERE channel_id = ? ORDER BY id ASC').all(channelId);
}
export function getUserAssignment(userId) {
  const active = db.prepare('SELECT * FROM frequencies WHERE controller_id = ?').get(userId);
  if (active) return { type: 'active', frequency: active };
  const queued = db.prepare(`SELECT q.channel_id, f.channel_name FROM controller_queue q
    JOIN frequencies f ON f.channel_id = q.channel_id WHERE q.user_id = ? LIMIT 1`).get(userId);
  return queued ? { type: 'queued', frequency: queued } : null;
}

export const claimFrequency = db.transaction((channelId, channelName, userId) => {
  ensureFrequency(channelId, channelName);
  const existing = getUserAssignment(userId);
  if (existing) return { result: 'already_assigned', assignment: existing };
  const frequency = getFrequency(channelId);
  if (!frequency.controller_id) {
    db.prepare('UPDATE frequencies SET controller_id = ?, claimed_at = ? WHERE channel_id = ?')
      .run(userId, Date.now(), channelId);
    return { result: 'active' };
  }
  db.prepare('INSERT INTO controller_queue(channel_id, user_id, queued_at) VALUES(?, ?, ?)')
    .run(channelId, userId, Date.now());
  return { result: 'queued' };
});

export const releaseFrequency = db.transaction((channelId, expectedUserId = null) => {
  const frequency = getFrequency(channelId);
  if (!frequency?.controller_id || (expectedUserId && frequency.controller_id !== expectedUserId)) return null;
  const previousControllerId = frequency.controller_id;
  const next = db.prepare('SELECT user_id FROM controller_queue WHERE channel_id = ? ORDER BY id ASC LIMIT 1').get(channelId);
  if (next) {
    db.prepare('DELETE FROM controller_queue WHERE channel_id = ? AND user_id = ?').run(channelId, next.user_id);
    db.prepare('UPDATE frequencies SET controller_id = ?, claimed_at = ? WHERE channel_id = ?')
      .run(next.user_id, Date.now(), channelId);
  } else {
    db.prepare('UPDATE frequencies SET controller_id = NULL, claimed_at = NULL WHERE channel_id = ?').run(channelId);
  }
  return { previousControllerId, nextControllerId: next?.user_id || null };
});

export function removeFromQueue(userId) {
  return db.prepare('DELETE FROM controller_queue WHERE user_id = ?').run(userId).changes;
}
