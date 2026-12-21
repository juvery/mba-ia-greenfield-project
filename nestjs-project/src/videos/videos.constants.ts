const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const HOUR_IN_SECONDS = 60 * 60;

export const MAX_VIDEO_SIZE_BYTES = 10 * GIB;
export const UPLOAD_PART_SIZE_BYTES = 64 * MIB;
export const MAX_UPLOAD_PARTS = MAX_VIDEO_SIZE_BYTES / UPLOAD_PART_SIZE_BYTES;

/** Same period as MINIO_API_STALE_UPLOADS_EXPIRY in compose.yaml. */
export const UPLOAD_LIFETIME_MS = 7 * 24 * HOUR_IN_SECONDS * 1000;
export const PART_URL_EXPIRY_SECONDS = HOUR_IN_SECONDS;
export const PLAYBACK_URL_EXPIRY_SECONDS = 6 * HOUR_IN_SECONDS;

export const ACCEPTED_CONTENT_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;
export type AcceptedContentType = (typeof ACCEPTED_CONTENT_TYPES)[number];
