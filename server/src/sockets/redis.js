import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { env } from '../config/env.js';

let commandClientPromise = null;

const makeClient = (label) => {
  const client = createClient({ url: env.redisUrl });
  client.on('error', (error) => console.warn(`[redis] ${label} error: ${error.message}`));
  return client;
};

/** Attach the Socket.IO Redis adapter so rooms and broadcasts work across Vercel instances. */
export function attachRedisAdapter(io) {
  if (!env.redisUrl) return false;

  const pubClient = makeClient('pub');
  const subClient = pubClient.duplicate();
  subClient.on('error', (error) => console.warn(`[redis] sub error: ${error.message}`));

  // node-redis queues commands until connected, so the adapter can attach immediately.
  void Promise.all([pubClient.connect(), subClient.connect()]).catch((error) => {
    console.warn('[redis] adapter connection failed:', error.message);
  });

  io.adapter(createAdapter(pubClient, subClient));
  return true;
}

/** Shared command client for presence and the Redis emitter used by API function invocations. */
export function getRedisCommandClient() {
  if (!env.redisUrl) return Promise.resolve(null);

  if (!commandClientPromise) {
    commandClientPromise = (async () => {
      const client = makeClient('command');
      await client.connect();
      return client;
    })().catch((error) => {
      commandClientPromise = null;
      throw error;
    });
  }

  return commandClientPromise;
}
