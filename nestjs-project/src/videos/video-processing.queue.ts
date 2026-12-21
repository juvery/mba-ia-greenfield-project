import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  ENQUEUE_TIMEOUT_MS,
  PROCESS_VIDEO_JOB,
  PROCESSING_ATTEMPTS,
  PROCESSING_BACKOFF_MS,
  type ProcessVideoJobData,
  VIDEO_PROCESSING_QUEUE,
} from './video-processing.constants';

@Injectable()
export class VideoProcessingQueue {
  constructor(
    @InjectQueue(VIDEO_PROCESSING_QUEUE)
    private readonly queue: Queue<ProcessVideoJobData>,
  ) {}

  /**
   * Asks for the processing of a video. Safe to repeat: the video id is the job
   * id, so a job that still exists is not duplicated, and finished jobs are
   * removed so the same video can be enqueued again.
   */
  async enqueue(videoId: string): Promise<void> {
    // With Redis down, BullMQ would hold the command until it reconnects
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Timed out while enqueueing the video')),
        ENQUEUE_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([this.add(videoId), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async add(videoId: string): Promise<void> {
    await this.queue.add(
      PROCESS_VIDEO_JOB,
      { video_id: videoId },
      {
        jobId: videoId,
        attempts: PROCESSING_ATTEMPTS,
        backoff: { type: 'exponential', delay: PROCESSING_BACKOFF_MS },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }
}
