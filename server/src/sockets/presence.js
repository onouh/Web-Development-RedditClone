import { env } from '../config/env.js';
import { getRedisCommandClient } from './redis.js';

const ONLINE_SET = 'threadit:presence:online';
const PRESENCE_TTL_SECONDS = 3600;
const userKey = (userId) => `threadit:presence:user:${userId}`;

// In-memory fallback for local development and tests when REDIS_URL is not set.
const localSockets = new Map();

const CONNECT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
if count == 1 then
  redis.call('SADD', KEYS[2], ARGV[1])
  return 1
end
return 0
`;

const DISCONNECT_SCRIPT = `
local count = redis.call('DECR', KEYS[1])
if count <= 0 then
  redis.call('DEL', KEYS[1])
  redis.call('SREM', KEYS[2], ARGV[1])
  return 0
end
return count
`;

/** Returns true when this socket is the user's first active connection. */
export async function registerPresence(userId, socketId) {
  const id = String(userId);

  if (!env.redisUrl) {
    if (!localSockets.has(id)) localSockets.set(id, new Set());
    localSockets.get(id).add(socketId);
    return localSockets.get(id).size === 1;
  }

  const client = await getRedisCommandClient();
  const result = await client.eval(CONNECT_SCRIPT, {
    keys: [userKey(id), ONLINE_SET],
    arguments: [id, String(PRESENCE_TTL_SECONDS)],
  });
  return Number(result) === 1;
}

/** Returns true when the user's last active connection closed. */
export async function unregisterPresence(userId, socketId) {
  const id = String(userId);

  if (!env.redisUrl) {
    const sockets = localSockets.get(id);
    if (!sockets) return false;
    sockets.delete(socketId);
    if (sockets.size) return false;
    localSockets.delete(id);
    return true;
  }

  const client = await getRedisCommandClient();
  const result = await client.eval(DISCONNECT_SCRIPT, {
    keys: [userKey(id), ONLINE_SET],
    arguments: [id],
  });
  return Number(result) === 0;
}

export async function listOnlineUsers() {
  if (!env.redisUrl) return [...localSockets.keys()];

  const client = await getRedisCommandClient();
  const ids = await client.sMembers(ONLINE_SET);
  if (!ids.length) return [];

  const alive = await Promise.all(ids.map(async (id) => ((await client.exists(userKey(id))) ? id : null)));
  const stale = ids.filter((id, index) => !alive[index]);
  if (stale.length) await client.sRem(ONLINE_SET, stale);
  return alive.filter(Boolean);
}
