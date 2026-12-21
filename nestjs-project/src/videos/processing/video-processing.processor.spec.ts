import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { VideoFailureReason } from '../entities/video.entity';
import type { ProcessVideoJobData } from '../video-processing.constants';
import { InvalidMediaError } from './ffmpeg.errors';
import {
  InvalidMediaJobError,
  VideoProcessingProcessor,
} from './video-processing.processor';
import { VideoProcessingService } from './video-processing.service';

function buildJob(attemptsMade: number): Job<ProcessVideoJobData> {
  return {
    data: { video_id: 'video-id' },
    attemptsMade,
    opts: { attempts: 3 },
  } as Job<ProcessVideoJobData>;
}

describe('VideoProcessingProcessor', () => {
  const videoProcessingService = {
    process: jest.fn(),
    markAsFailed: jest.fn(),
  };
  let processor: VideoProcessingProcessor;

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    jest.spyOn(Logger.prototype, 'error').mockReturnValue(undefined);
    processor = new VideoProcessingProcessor(
      videoProcessingService as unknown as VideoProcessingService,
    );
  });

  describe('process', () => {
    it('should process the video of the job', async () => {
      await processor.process(buildJob(0));

      expect(videoProcessingService.process).toHaveBeenCalledWith('video-id');
    });

    it('should turn invalid media into an error without retry', async () => {
      videoProcessingService.process.mockRejectedValue(
        new InvalidMediaError('no video track'),
      );

      await expect(processor.process(buildJob(0))).rejects.toThrow(
        UnrecoverableError,
      );
    });

    it('should let other errors through, to be retried', async () => {
      const failure = new Error('storage unavailable');
      videoProcessingService.process.mockRejectedValue(failure);

      await expect(processor.process(buildJob(0))).rejects.toBe(failure);
    });
  });

  describe('onFailed', () => {
    it.each([1, 2])(
      'should wait for the next attempt after failure %d of 3',
      async (attemptsMade) => {
        await processor.onFailed(buildJob(attemptsMade), new Error('x'));

        expect(videoProcessingService.markAsFailed).not.toHaveBeenCalled();
      },
    );

    it.each<[string, number, Error, VideoFailureReason]>([
      [
        'the last attempt fails',
        3,
        new Error('x'),
        VideoFailureReason.PROCESSING_FAILED,
      ],
      [
        'the job stalls more than allowed',
        1,
        new UnrecoverableError('job stalled more than allowable limit'),
        VideoFailureReason.PROCESSING_FAILED,
      ],
      [
        'the media is invalid',
        1,
        new InvalidMediaJobError('no video track'),
        VideoFailureReason.INVALID_MEDIA,
      ],
    ])(
      'should mark the video as failed when %s',
      async (_case, attemptsMade, error, reason) => {
        await processor.onFailed(buildJob(attemptsMade), error);

        expect(videoProcessingService.markAsFailed).toHaveBeenCalledWith(
          'video-id',
          reason,
        );
      },
    );

    it('should not throw when the failure cannot be saved', async () => {
      videoProcessingService.markAsFailed.mockRejectedValue(
        new Error('database unavailable'),
      );

      await expect(
        processor.onFailed(buildJob(3), new Error('x')),
      ).resolves.toBeUndefined();
    });
  });
});
