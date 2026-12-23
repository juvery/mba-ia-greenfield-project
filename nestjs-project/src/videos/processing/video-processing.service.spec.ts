import { Logger } from '@nestjs/common';
import { Repository } from 'typeorm';
import { StorageService } from '../../storage/storage.service';
import {
  Video,
  VideoFailureReason,
  VideoStatus,
} from '../entities/video.entity';
import { InvalidMediaError } from './ffmpeg.errors';
import { FfmpegService } from './ffmpeg.service';
import { VideoProcessingService } from './video-processing.service';

const VIDEO_ID = 'video-id';
const MP4_FAMILY = 'mov,mp4,m4a,3gp,3g2,mj2';
const MATROSKA_FAMILY = 'matroska,webm';

describe('VideoProcessingService', () => {
  const videoRepository = { findOneBy: jest.fn(), update: jest.fn() };
  const storageService = {
    signInternalReadUrl: jest.fn(),
    putObject: jest.fn(),
  };
  const ffmpegService = { probe: jest.fn(), extractThumbnail: jest.fn() };
  let service: VideoProcessingService;

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    videoRepository.findOneBy.mockResolvedValue({
      id: VIDEO_ID,
      status: VideoStatus.PROCESSING,
      video_key: 'videos/video-id/original',
      content_type: 'video/mp4',
    });
    ffmpegService.probe.mockResolvedValue({
      durationSeconds: 2,
      metadata: { container: MP4_FAMILY, width: 320 },
    });
    service = new VideoProcessingService(
      videoRepository as unknown as Repository<Video>,
      storageService as unknown as StorageService,
      ffmpegService as unknown as FfmpegService,
    );
  });

  it.each([
    null,
    { status: VideoStatus.DRAFT },
    { status: VideoStatus.READY },
    { status: VideoStatus.ERROR },
  ])('should do nothing for %j', async (video) => {
    videoRepository.findOneBy.mockResolvedValue(video);

    await service.process(VIDEO_ID);

    expect(ffmpegService.probe).not.toHaveBeenCalled();
    expect(videoRepository.update).not.toHaveBeenCalled();
  });

  it('should become ready only after the thumbnail is stored', async () => {
    await service.process(VIDEO_ID);

    expect(videoRepository.update).toHaveBeenCalledWith(
      { id: VIDEO_ID, status: VideoStatus.PROCESSING },
      {
        status: VideoStatus.READY,
        duration_seconds: 2,
        metadata: { container: MP4_FAMILY, width: 320 },
        thumbnail_key: 'videos/video-id/thumbnail.jpg',
      },
    );
    const [stored] = storageService.putObject.mock.invocationCallOrder;
    const [updated] = videoRepository.update.mock.invocationCallOrder;
    expect(stored).toBeLessThan(updated);
  });

  describe('declared type', () => {
    const processAs = (contentType: string, container: string) => {
      videoRepository.findOneBy.mockResolvedValue({
        id: VIDEO_ID,
        status: VideoStatus.PROCESSING,
        content_type: contentType,
      });
      ffmpegService.probe.mockResolvedValue({
        durationSeconds: 2,
        metadata: { container },
      });
      return service.process(VIDEO_ID);
    };

    it.each([
      ['video/mp4', MATROSKA_FAMILY],
      ['video/quicktime', MATROSKA_FAMILY],
      ['video/webm', MP4_FAMILY],
    ])('should refuse %s with content %s', async (contentType, container) => {
      await expect(processAs(contentType, container)).rejects.toThrow(
        InvalidMediaError,
      );
      expect(ffmpegService.extractThumbnail).not.toHaveBeenCalled();
      expect(videoRepository.update).not.toHaveBeenCalled();
    });

    it.each([
      ['video/mp4', MP4_FAMILY],
      ['video/quicktime', MP4_FAMILY],
      ['video/webm', MATROSKA_FAMILY],
    ])('should accept %s with content %s', async (contentType, container) => {
      await processAs(contentType, container);

      expect(videoRepository.update).toHaveBeenCalledTimes(1);
    });
  });

  it('should leave the video in processing when a step fails', async () => {
    const failure = new Error('storage unavailable');
    storageService.putObject.mockRejectedValue(failure);

    await expect(service.process(VIDEO_ID)).rejects.toBe(failure);
    expect(videoRepository.update).not.toHaveBeenCalled();
  });

  it('should mark as failed only a video in processing', async () => {
    await service.markAsFailed(VIDEO_ID, VideoFailureReason.INVALID_MEDIA);

    expect(videoRepository.update).toHaveBeenCalledWith(
      { id: VIDEO_ID, status: VideoStatus.PROCESSING },
      {
        status: VideoStatus.ERROR,
        failure_reason: VideoFailureReason.INVALID_MEDIA,
      },
    );
  });
});
