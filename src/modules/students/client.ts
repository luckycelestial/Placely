import { apiCall, uploadFile } from '@/shared/api-client';

/**
 * Resizes and compresses an image file in the browser so mobile camera photos (>2MB)
 * fit cleanly under the 2MB avatar limit as JPEG.
 */
async function prepareAvatarFile(file: File): Promise<File> {
  const MAX_BYTES = 2 * 1024 * 1024;
  const ALLOWED_DIRECT = new Set(['image/jpeg', 'image/png', 'image/webp']);

  if (file.size <= 512 * 1024 && ALLOWED_DIRECT.has(file.type)) {
    return file;
  }

  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality)
      );
      if (blob && blob.size <= MAX_BYTES) {
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'avatar';
        return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
      }
    }
  } catch {
    // Fall back to original file if browser cannot decode (e.g., unsupported format)
  }

  return file;
}

/**
 * Client-side avatar upload orchestrator (uploads to Google Drive via /api/upload then updates user record via /api/rpc).
 */
export async function uploadAvatarClient(userId: string, file: File | Blob): Promise<string> {
  const rawFile = file instanceof File ? file : new File([file], 'avatar.png', { type: file.type || 'image/png' });
  const fileObj = await prepareAvatarFile(rawFile);
  if (fileObj.size > 2 * 1024 * 1024) {
    throw new Error('Image is still larger than 2MB after compression. Please choose a smaller image.');
  }
  const uploaded = await uploadFile(fileObj, 'avatar', 'Profile');
  if (uploaded?.url) {
    await apiCall('updateProfilePicture', userId, uploaded.url);
    return uploaded.url;
  }
  throw new Error('Failed to upload avatar');
}
