import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { connectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { setIO } from './realtime.js';
import { attachRedisAdapter } from './redis.js';
import { listOnlineUsers, registerPresence, unregisterPresence } from './presence.js';
import { markConversationRead, requireParticipant, sendMessage } from '../services/chatService.js';

const typingPayload = (socket, conversationId, isTyping) => ({
  conversationId: String(conversationId),
  userId: String(socket.user._id),
  username: socket.user.username,
  displayName: socket.user.displayName || socket.user.username,
  isTyping,
});

// Public path /api/socket.io stays under the /api/* rewrite to the server service.
export const SOCKET_PATH = '/api/socket.io';

export function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    path: SOCKET_PATH,
    cors: { origin: env.corsOrigins, credentials: true },
    maxHttpBufferSize: 1_000_000,
  });
  setIO(io);

  if (env.redisUrl) {
    attachRedisAdapter(io);
  } else if (env.isProduction) {
    console.warn('[socket] REDIS_URL is not set; realtime events will not cross function instances');
  }

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token) return next(new Error('Authentication required'));
      const payload = verifyAccessToken(token);
      await connectDatabase();
      const user = await User.findById(payload.sub).select(
        'username displayName avatarUrl postKarma commentKarma createdAt',
      );
      if (!user) return next(new Error('Account not found'));
      socket.user = user;
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = String(socket.user._id);
    socket.join(`user:${userId}`);

    void registerPresence(userId, socket.id)
      .then(async (becameOnline) => {
        const ids = await listOnlineUsers();
        socket.emit('presence:list', ids);
        if (becameOnline) io.emit('presence:update', { userId, online: true });
      })
      .catch((error) => console.warn('[presence] failed to register socket:', error.message));

    const safe = (handler) => async (payload, ack) => {
      try {
        const result = await handler(payload || {});
        if (typeof ack === 'function') ack({ ok: true, ...result });
      } catch (error) {
        if (typeof ack === 'function') ack({ ok: false, error: error.message });
      }
    };

    socket.on(
      'conversation:join',
      safe(async ({ conversationId }) => {
        await requireParticipant(conversationId, userId);
        socket.join(`conversation:${conversationId}`);
        return {};
      }),
    );

    socket.on('conversation:leave', ({ conversationId } = {}) => {
      if (conversationId) socket.leave(`conversation:${conversationId}`);
    });

    socket.on(
      'message:send',
      safe(async ({ conversationId, content, tempId }) => {
        const message = await sendMessage({ conversationId, senderId: userId, content, tempId });
        return { message };
      }),
    );

    socket.on('typing:start', ({ conversationId } = {}) => {
      if (!conversationId) return;
      socket.to(`conversation:${conversationId}`).emit('typing:update', typingPayload(socket, conversationId, true));
    });

    socket.on('typing:stop', ({ conversationId } = {}) => {
      if (!conversationId) return;
      socket.to(`conversation:${conversationId}`).emit('typing:update', typingPayload(socket, conversationId, false));
    });

    socket.on(
      'conversation:read',
      safe(async ({ conversationId }) => {
        await markConversationRead(conversationId, userId);
        socket.to(`conversation:${conversationId}`).emit('conversation:read', {
          conversationId: String(conversationId),
          userId,
        });
        return {};
      }),
    );

    socket.on('disconnect', () => {
      void unregisterPresence(userId, socket.id)
        .then((wentOffline) => {
          if (wentOffline) io.emit('presence:update', { userId, online: false });
        })
        .catch((error) => console.warn('[presence] failed to remove socket:', error.message));
    });
  });

  return io;
}
