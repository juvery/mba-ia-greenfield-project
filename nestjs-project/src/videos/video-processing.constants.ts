export const VIDEO_PROCESSING_QUEUE = 'video-processing';
export const PROCESS_VIDEO_JOB = 'video.process';

export const PROCESSING_ATTEMPTS = 3;
/** Wait before the second attempt; doubles for the third. */
export const PROCESSING_BACKOFF_MS = 5_000;
/** Longest wait for Redis to accept a job. */
export const ENQUEUE_TIMEOUT_MS = 5_000;

export interface ProcessVideoJobData {
  video_id: string;
}
