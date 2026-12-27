import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const databasePath = config.databasePath;
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

function emptyDatabase() { return { frequencies: [], queue: [], nextQueueId: 1 }; }
function loadDatabase() {
  if (!fs.existsSync(databasePath)) {
    const initial = emptyDatabase();
    fs.writeFileSync(databasePath, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(databasePath, 'utf8'));
    return {
      frequencies: Array.isArray(parsed.frequencies) ? parsed.frequencies : [],
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
      nextQueueId: Number.isInteger(parsed.nextQueueId) ? parsed.nextQueueId : 1
    };
  } catch (error) {
    const backup = databasePath + '.corrupt-' + Date.now() + '.bak';
    fs.copyFileSync(databasePath, backup);
    throw new Error('Invalid database JSON. Backup: ' + backup + '. ' + error.message);
  }
}
let state = loadDatabase();
function saveDatabase() {
  const temp = databasePath + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  fs.renameSync(temp, databasePath);
}

export function syncFrequencies(channels) {
  const ids = new Set(channels.map((c) => c.id));
  for (const c of channels) {
    const existing = state.frequencies.find((f) => f.channel_id === c.id);
    if (existing) {
      existing.channel_name = c.name;
      existing.category_name = c.categoryName || 'Other Frequencies';
    } else state.frequencies.push({
      channel_id: c.id, channel_name: c.name, category_name: c.categoryName || 'Other Frequencies',
      controller_id: null, claimed_at: null
    });
  }
  const removed = new Set(state.frequencies.filter((f) => !ids.has(f.channel_id)).map((f) => f.channel_id));
  state.frequencies = state.frequencies.filter((f) => ids.has(f.channel_id));
  state.queue = state.queue.filter((q) => !removed.has(q.channel_id));
  saveDatabase();
}
export function ensureFrequency(channelId, channelName, categoryName = 'Other Frequencies') {
  const f = state.frequencies.find((x) => x.channel_id === channelId);
  if (f) { f.channel_name = channelName; f.category_name = categoryName; }
  else state.frequencies.push({ channel_id: channelId, channel_name: channelName, category_name: categoryName, controller_id: null, claimed_at: null });
  saveDatabase();
}
export function getFrequency(channelId) { return state.frequencies.find((f) => f.channel_id === channelId) || null; }
export function getAllFrequencies() {
  return [...state.frequencies].sort((a, b) => (a.category_name || '').localeCompare(b.category_name || '') || a.channel_name.localeCompare(b.channel_name));
}
export function getQueue(channelId) {
  return state.queue.filter((q) => q.channel_id === channelId).sort((a, b) => a.id - b.id).map(({ user_id, queued_at }) => ({ user_id, queued_at }));
}
export function getQueuePosition(channelId, userId) { return getQueue(channelId).findIndex((q) => q.user_id === userId) + 1; }
export function getUserAssignment(userId) {
  const active = state.frequencies.find((f) => f.controller_id === userId);
  if (active) return { type: 'active', frequency: { ...active } };
  const queued = state.queue.find((q) => q.user_id === userId);
  if (!queued) return null;
  const f = getFrequency(queued.channel_id);
  return f ? { type: 'queued', frequency: { channel_id: f.channel_id, channel_name: f.channel_name } } : null;
}
export function claimFrequency(channelId, channelName, userId, categoryName = 'Other Frequencies') {
  ensureFrequency(channelId, channelName, categoryName);
  const existing = getUserAssignment(userId);
  if (existing) return { result: 'already_assigned', assignment: existing };
  const f = getFrequency(channelId);
  if (!f.controller_id) {
    f.controller_id = userId; f.claimed_at = Date.now(); saveDatabase();
    return { result: 'active' };
  }
  state.queue.push({ id: state.nextQueueId++, channel_id: channelId, user_id: userId, queued_at: Date.now() });
  saveDatabase();
  return { result: 'queued' };
}
export function releaseFrequency(channelId, expectedUserId = null) {
  const f = getFrequency(channelId);
  if (!f?.controller_id || (expectedUserId && f.controller_id !== expectedUserId)) return null;
  const previousControllerId = f.controller_id;
  const next = state.queue.map((item, index) => ({ item, index })).filter(({ item }) => item.channel_id === channelId).sort((a, b) => a.item.id - b.item.id)[0];
  let nextControllerId = null;
  if (next) {
    nextControllerId = next.item.user_id; state.queue.splice(next.index, 1);
    f.controller_id = nextControllerId; f.claimed_at = Date.now();
  } else { f.controller_id = null; f.claimed_at = null; }
  saveDatabase();
  return { previousControllerId, nextControllerId };
}
export function removeFromQueue(userId) {
  const before = state.queue.length;
  state.queue = state.queue.filter((q) => q.user_id !== userId);
  const removed = before - state.queue.length;
  if (removed) saveDatabase();
  return removed;
}
