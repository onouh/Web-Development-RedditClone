import { upload } from '@vercel/blob/client';

const ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let accessToken = null;
let refreshPromise = null;

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const setAccessToken = (token) => {
  accessToken = token || null;
};

export const getAccessToken = () => accessToken;

export const socketOrigin = () => ORIGIN || window.location.origin;

export function socketPath() {
  // Same public prefix as the API, so both the Vercel rewrite and Vite proxy cover it.
  return import.meta.env.VITE_SOCKET_PATH || '/api/socket.io';
}

/**
 * Non-sensitive marker set alongside the HTTP-only refresh cookie. With a cross-origin API
 * (e.g. Vercel SPA + Render API) JavaScript cannot read the API-domain cookie, so probe
 * refresh unconditionally and let the cookie itself decide.
 */
export const hasSessionHint = () =>
  Boolean(ORIGIN) ||
  (typeof document !== 'undefined' && document.cookie.split('; ').includes('threadit_session=1'));

export const clearSessionHint = () => {
  if (typeof document === 'undefined') return;
  document.cookie = 'threadit_session=; Max-Age=0; path=/; SameSite=Lax';
};

export async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = fetch(`${ORIGIN}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) {
          clearSessionHint();
          throw new Error('No active session');
        }
        const data = await response.json();
        setAccessToken(data.accessToken);
        return data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function parse(response) {
  if (response.status === 204) return null;
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new ApiError(
      data?.error?.message || `Request failed (${response.status})`,
      response.status,
      data?.error?.details,
    );
  }
  return data;
}

export async function api(path, { method = 'GET', body, formData } = {}) {
  const request = async (token) => {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${ORIGIN}/api${path}`, {
      method,
      credentials: 'include',
      headers,
      body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
    });
  };

  let response = await request(accessToken);
  if (response.status === 401 && accessToken) {
    try {
      const session = await refreshSession();
      setAccessToken(session.accessToken);
      response = await request(session.accessToken);
    } catch {
      setAccessToken(null);
    }
  }
  return parse(response);
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_UPLOAD_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export async function uploadImage(file) {
  if (!file) throw new ApiError('Choose an image to upload', 400);
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError('Images must be 5 MB or smaller', 400);
  if (file.type && !ALLOWED_UPLOAD_TYPES.has(file.type)) {
    throw new ApiError('Only PNG, JPEG, WebP or GIF images are allowed', 400);
  }

  const runUpload = async () => {
    const token = getAccessToken();
    const blob = await upload(file.name, file, {
      access: 'public',
      handleUploadUrl: `${ORIGIN}/api/uploads`,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      contentType: file.type || undefined,
    });
    return { url: blob.url, size: file.size };
  };

  try {
    return await runUpload();
  } catch {
    // Access tokens are short-lived; refresh once and retry the token request.
    const session = await refreshSession().catch(() => null);
    if (!session) throw new ApiError('Please log in again to upload images', 401);
    try {
      return await runUpload();
    } catch (error) {
      throw new ApiError(error?.message || 'Image upload failed', 400);
    }
  }
}

export const API_ORIGIN = ORIGIN;

export function mediaUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${ORIGIN}${path}`;
}
