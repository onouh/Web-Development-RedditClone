import http from 'node:http';
import app from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { initSocketServer } from './sockets/index.js';

const host = process.env.HOST || (env.isProduction ? '0.0.0.0' : '127.0.0.1');
const server = http.createServer(app);
initSocketServer(server);

// On Vercel, export the HTTP server and let the runtime drive it (HTTP + WebSocket upgrades).
// Local runs connect to MongoDB first, then listen on the configured port.
if (!process.env.VERCEL) {
  const start = async () => {
    await connectDatabase();
    server.listen(env.port, host, () => {
      console.log(`[api] listening on http://${host}:${env.port} (${env.nodeEnv})`);
      console.log(`[api] Swagger UI: http://${host}:${env.port}/api-docs`);
    });
  };

  const shutdown = async (signal) => {
    console.log(`[api] ${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  start().catch((error) => {
    console.error('[api] failed to start:', error.message);
    process.exit(1);
  });
}

export default server;
