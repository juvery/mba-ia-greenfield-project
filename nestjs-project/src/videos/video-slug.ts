import { randomBytes } from 'node:crypto';

const SLUG_BYTES = 8;

/** Random public identifier of a video: 11 URL-safe characters. */
export function generateVideoSlug(): string {
  return randomBytes(SLUG_BYTES).toString('base64url');
}
