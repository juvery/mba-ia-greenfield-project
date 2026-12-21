export interface UploadedPart {
  partNumber: number;
  sizeBytes: number;
  etag: string;
}

export interface SignPartUrlInput {
  key: string;
  uploadId: string;
  partNumber: number;
  sizeBytes: number;
  expiresInSeconds: number;
}

export interface SignPublicReadUrlInput {
  key: string;
  expiresInSeconds: number;
  /** When set, the storage answers as an attachment with this name. */
  downloadFilename?: string;
}
