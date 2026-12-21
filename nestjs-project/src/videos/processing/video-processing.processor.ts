import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { VideoFailureReason } from '../entities/video.entity';
import {
  type ProcessVideoJobData,
  VIDEO_PROCESSING_QUEUE,
} from '../video-processing.constants';
import { InvalidMediaError } from './ffmpeg.errors';
import { VideoProcessingService } from './video-processing.service';

/** Ends the job at once: another attempt would find the same bad file. */
export class InvalidMediaJobError extends UnrecoverableError {}

@Processor(VIDEO_PROCESSING_QUEUE)
export class VideoProcessingProcessor extends WorkerHost {
  private readonly logger = new Logger(VideoProcessingProcessor.name);

  constructor(private readonly videoProcessingService: VideoProcessingService) {
    super();
  }

  async process(job: Job<ProcessVideoJobData>): Promise<void> {
    try {
      await this.videoProcessingService.process(job.data.video_id);
    } catch (error) {
      if (error instanceof InvalidMediaError) {
        throw new InvalidMediaJobError(error.message);
      }
      throw error;
    }
  }

  /** Emitted after every failed attempt, including the ones to be retried. */
  @OnWorkerEvent('failed')
  async onFailed(
    job: Job<ProcessVideoJobData> | undefined,
    error: Error,
  ): Promise<void> {
    if (!job) return;
    const { video_id: videoId } = job.data;
    // BullMQ also ends this way a job that stalled more than allowed
    const isFinal =
      error instanceof UnrecoverableError ||
      job.attemptsMade >= (job.opts.attempts ?? 1);
    this.logger.warn(
      `Processing of video ${videoId} failed (attempt ${job.attemptsMade}, ${isFinal ? 'final' : 'will retry'}): ${error.message}`,
    );
    if (!isFinal) return;

    try {
      await this.videoProcessingService.markAsFailed(
        videoId,
        error instanceof InvalidMediaJobError
          ? VideoFailureReason.INVALID_MEDIA
          : VideoFailureReason.PROCESSING_FAILED,
      );
    } catch (failure) {
      // Nobody awaits an event handler, so rethrowing would end the process.
      // The video stays in processing and completing the upload again retries it
      this.logger.error(`Could not mark video ${videoId} as failed`, failure);
    }
  }

  @OnWorkerEvent('error')
  onError(error: Error): void {
    this.logger.error('Video worker error', error.stack);
  }
}
