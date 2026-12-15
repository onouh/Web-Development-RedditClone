import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Load server/.env first, then a root-level .env if present (without overriding).
// here = server/src/config, so: server/.env is ../../.env, repo root is ../../../.env
dotenv.config({ path: path.resolve(here, '../../.env') });
dotenv.config({ path: path.resolve(here, '../../../.env') });

const bool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const list = (value, fallback = []) =>
  (value ? String(value).split(',') : fallback).map((item) => item.trim()).filter(Boolean);

const stripTrailingSlash = (value) => String(value || '').trim().replace(/\/+$/, '');

const toOrigin = (value) => {
  const cleaned = stripTrailingSlash(value);
  if (!cleaned) return null;
  return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
};

const isProduction = process.env.NODE_ENV === 'production';
const clientUrl = stripTrailingSlash(process.env.CLIENT_URL || 'http://localhost:5173');
const vercelOrigins = [
  process.env.VERCEL_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
]
  .map(toOrigin)
  .filter(Boolean);
const defaultOrigins = isProduction
  ? [clientUrl]
  : [clientUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'];
const corsOrigins = [
  ...new Set([...list(process.env.CORS_ORIGINS, defaultOrigins), ...vercelOrigins].map(stripTrailingSlash).filter(Boolean)),
];

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  isTest: process.env.NODE_ENV === 'test',
  // 5050 by default: macOS AirPlay Receiver commonly occupies 5000.
  port: Number(process.env.PORT) || 5050,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/reddit_clone?replicaSet=rs0',
  jwtSecret: process.env.JWT_SECRET || 'dev-access-secret-change-me',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me',
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS || 7),
  clientUrl,
  corsOrigins,
  crossSiteCookies: bool(process.env.CROSS_SITE_COOKIES, false),
  redisUrl: process.env.REDIS_URL || '',
  ai: {
    provider: (process.env.AI_PROVIDER || 'gemini').toLowerCase(),
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL_NAME || 'gemini-2.0-flash',
    baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  },
  seedPassword: process.env.SEED_PASSWORD || 'Password123!',
};

export const publicUserFields =
  'username displayName bio avatarUrl bannerUrl postKarma commentKarma createdAt';
