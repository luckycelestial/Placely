import { apiCall, uploadFileToR2 } from '@/shared/api-client';

/**
 * Client-side avatar upload orchestrator (uploads to R2 via /api/upload then updates user record via /api/rpc).
 */
export async function uploadAvatarClient(userId: string, file: File | Blob): Promise<string> {
  const fileObj = file instanceof File ? file : new File([file], 'avatar.png', { type: file.type || 'image/png' });
  const uploaded = await uploadFileToR2(fileObj, 'avatar');
  if (uploaded?.url) {
    await apiCall('updateProfilePicture', userId, uploaded.url);
    return uploaded.url;
  }
  throw new Error('Failed to upload avatar to R2');
}
