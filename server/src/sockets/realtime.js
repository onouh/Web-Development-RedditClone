import { Emitter } from '@socket.io/redis-emitter';
import { env } from '../config/env.js';
import { getRedisCommandClient } from './redis.js';

/**
 * Realtime event bridge. With REDIS_URL set, events are published through Redis so
 * REST/API function instances can reach sockets connected to any socket function instance.
 * Without REDIS_URL (local dev/tests), events go to the in-process Socket.IO server.
 */
let io = null;
let emitterPromise = null;

export const setIO = (instance) => {
  io = instance;
};

export const getIO = () => io;

function getEmitter() {
  if (!env.redisUrl) return Promise.resolve(null);
  if (!emitterPromise) {
    emitterPromise = getRedisCommandClient()
      .then((client) => (client ? new Emitter(client) : null))
      .catch((error) => {
        emitterPromise = null;
        console.warn('[realtime] Redis emitter unavailable:', error.message);
        return null;
      });
  }
  return emitterPromise;
}

const broadcast = (rooms, event, payload) => {
  const targets = (Array.isArray(rooms) ? rooms : [rooms]).filter(Boolean).map(String);
  if (!targets.length) return;

  if (env.redisUrl) {
    void getEmitter().then((emitter) => emitter?.to(targets).emit(event, payload));
    return;
  }

  if (io) io.to(targets).emit(event, payload);
};

export const emitToUser = (userId, event, payload) => {
  if (!userId) return;
  broadcast(`user:${String(userId)}`, event, payload);
};

export const emitToConversation = (conversationId, event, payload) => {
  if (!conversationId) return;
  broadcast(`conversation:${String(conversationId)}`, event, payload);
};

export const emitToRooms = (rooms, event, payload) => {
  broadcast(rooms, event, payload);
};
