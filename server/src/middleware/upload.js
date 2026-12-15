import { handleUpload as handleBlobUpload } from '@vercel/blob/client';
import { ApiError, asyncHandler } from '../utils/http.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/**
 * Browser uploads go directly to Vercel Blob. This route only authorizes the upload
 * and returns a short-lived client token, so the file never passes through the function.
 */
export const createUploadToken = asyncHandler(async (req, res) => {
  if (!req.user) throw new ApiError(401, 'Authentication required');
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new ApiError(503, 'Image uploads are not configured');
  }
  if (!req.body || req.body.type !== 'blob.generate-client-token') {
    throw new ApiError(400, 'Invalid upload request');
  }

  try {
    const result = await handleBlobUpload({
      request: req,
      body: req.body,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ALLOWED_IMAGE_TYPES,
        maximumSizeInBytes: MAX_UPLOAD_BYTES,
        addRandomSuffix: true,
      }),
    });
    res.json(result);
  } catch (error) {
    if (error?.name === 'BlobError') {
      throw new ApiError(400, error.message || 'Upload request failed');
    }
    throw error;
  }
});
