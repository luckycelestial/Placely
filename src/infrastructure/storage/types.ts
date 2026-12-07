export const R2_LIMITS = {
  avatar: {
    maxBytes: 2 * 1024 * 1024, // 2 MB
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    label: '2MB (JPEG, PNG, WebP)',
  },
  resume: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    allowedMimeTypes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    label: '5MB (PDF, DOC, DOCX)',
  },
  document: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    allowedMimeTypes: [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    label: '5MB (PDF, Images, DOC, DOCX)',
  },
} as const;

export type StorageCategory = keyof typeof R2_LIMITS;

export interface StorageProvider {
  uploadBuffer(params: { key: string; buffer: Buffer; contentType: string }): Promise<{ key: string; url: string }>;
  getSignedDownloadUrl(key: string, expiresInSeconds?: number): Promise<string>;
  deleteFile(key: string): Promise<boolean>;
}
