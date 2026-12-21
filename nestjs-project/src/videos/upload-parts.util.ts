import { UPLOAD_PART_SIZE_BYTES } from './videos.constants';

export function countParts(sizeBytes: number): number {
  return Math.ceil(sizeBytes / UPLOAD_PART_SIZE_BYTES);
}

/** Exact size of a part: all are equal, except the last one. */
export function partSize(partNumber: number, sizeBytes: number): number {
  const partCount = countParts(sizeBytes);
  return partNumber < partCount
    ? UPLOAD_PART_SIZE_BYTES
    : sizeBytes - (partCount - 1) * UPLOAD_PART_SIZE_BYTES;
}
