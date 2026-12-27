import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const databasePath = config.databasePath;
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

function emptyDatabase() {
  return { frequencies: [], queue: [], nextQueueId: 1 };
}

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
    const backupPath = `${databasePath}.corrupt-${Date.now()}.bak`;
    fs.copyFileSync(databasePath, backupPath);
    throw new Error(`Database file is invalid JSON. A backup was saved to ${backupPath}. ${error.message}`);
  }
}

let state = loadDatabase();

function saveDatabase() {
  const temporaryPath = `${databasePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(state, null, 2));
  fs.renameSync(temporaryPath, databasePath);
}

export function ensureFrequency(channelId, channelName) {
  const existing = state.frequencies.find((item) => item.channel_id === channelId);
  if (existing) existing.channel_name = channelName;
  else state.frequencies.push({ channel_id: channelId, channel_name: channelName, controller_id: null, claimed_at: null });
  saveDatabase();
}

export function getFrequency(channelId) {
  return state.frequencies.find((item) => item.channel_id === channelId) || null;
}

export function getAllFrequencies() {
  return [...state.frequencies].sort((a, b) => a.channel_name.localeCompare(b.channel_name));
}

export function getQueue(channelId) {
  return state.queue
    .filter((item) => item.channel_id === channelId)
    .sort((a, b) => a.id - b.id)
    .map(({ user_id, queued_at }) => ({ user_id, queued_at }));
}

export function getUserAssignment(userId) {
  const active = state.frequencies.find((item) => item.controller_id === userId);
  if (active) return { type: 'active', frequency: { ...active } };

  const queued = state.queue.find((item) => item.user_id === userId);
  if (!queued) return null;
  const frequency = getFrequency(queued.channel_id);
  return frequency ? { type: 'queued', frequency: { channel_id: frequency.channel_id, channel_name: frequency.channel_name } } : null;
}

export function claimFrequency(channelId, channelName, userId) {
  ensureFrequency(channelId, channelName);
  const existing = getUserAssignment(userId);
  if (existing) return { result: 'already_assigned', assignment: existing };

  const frequency = getFrequency(channelId);
  if (!frequency.controller_id) {
    frequency.controller_id = userId;
    frequency.claimed_at = Date.now();
    saveDatabase();
    return { result: 'active' };
  }

  state.queue.push({ id: state.nextQueueId++, channel_id: channelId, user_id: userId, queued_at: Date.now() });
  saveDatabase();
  return { result: 'queued' };
}

export function releaseFrequency(channelId, expectedUserId = null) {
  const frequency = getFrequency(channelId);
  if (!frequency?.controller_id || (expectedUserId && frequency.controller_id !== expectedUserId)) return null;

  const previousControllerId = frequency.controller_id;
  const queueIndex = state.queue
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.channel_id === channelId)
    .sort((a, b) => a.item.id - b.item.id)[0];

  let nextControllerId = null;
  if (queueIndex) {
    nextControllerId = queueIndex.item.user_id;
    state.queue.splice(queueIndex.index, 1);
    frequency.controller_id = nextControllerId;
    frequency.claimed_at = Date.now();
  } else {
    frequency.controller_id = null;
    frequency.claimed_at = null;
  }

  saveDatabase();
  return { previousControllerId, nextControllerId };
}

export function removeFromQueue(userId) {
  const before = state.queue.length;
  state.queue = state.queue.filter((item) => item.user_id !== userId);
  const removed = before - state.queue.length;
  if (removed) saveDatabase();
  return removed;
}
