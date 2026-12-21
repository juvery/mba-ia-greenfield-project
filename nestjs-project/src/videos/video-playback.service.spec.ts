import { Repository } from 'typeorm';
import {
  VideoNotFoundException,
  VideoNotReadyException,
} from '../common/exceptions/domain.exception';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from './entities/video.entity';
import { VideoPlaybackService } from './video-playback.service';

const SLUG = 'abcdefghijk';
const SIX_HOURS = 21_600;

const readyVideo = {
  id: 'video-id',
  slug: SLUG,
  title: 'Video',
  status: VideoStatus.READY,
  original_filename: 'aula.mp4',
  video_key: 'videos/video-id/original',
  thumbnail_key: 'videos/video-id/thumbnail.jpg',
  duration_seconds: 2,
  metadata: { width: 320 },
};

describe('VideoPlaybackService', () => {
  const videoRepository = { findOneBy: jest.fn() };
  const storageService = { signPublicReadUrl: jest.fn() };
  let service: VideoPlaybackService;

  beforeEach(() => {
    jest.resetAllMocks();
    storageService.signPublicReadUrl.mockResolvedValue('http://signed');
    videoRepository.findOneBy.mockResolvedValue(readyVideo);
    service = new VideoPlaybackService(
      videoRepository as unknown as Repository<Video>,
      storageService as unknown as StorageService,
    );
  });

  it('should show everything about a ready video, and nothing internal', async () => {
    await expect(service.getDetails(SLUG)).resolves.toEqual({
      slug: SLUG,
      title: 'Video',
      status: VideoStatus.READY,
      duration_seconds: 2,
      metadata: { width: 320 },
      thumbnail_url: 'http://signed',
    });
  });

  it('should sign the stream for 6 hours, without a download name', async () => {
    await service.getStreamUrl(SLUG);

    expect(storageService.signPublicReadUrl).toHaveBeenCalledWith({
      key: 'videos/video-id/original',
      expiresInSeconds: SIX_HOURS,
    });
  });

  it('should sign the download for 6 hours with the original name', async () => {
    await service.getDownloadUrl(SLUG);

    expect(storageService.signPublicReadUrl).toHaveBeenCalledWith({
      key: 'videos/video-id/original',
      expiresInSeconds: SIX_HOURS,
      downloadFilename: 'aula.mp4',
    });
  });

  describe.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
    'with a video in %s',
    (status) => {
      beforeEach(() => {
        videoRepository.findOneBy.mockResolvedValue({ ...readyVideo, status });
      });

      it('should show only title and status', async () => {
        await expect(service.getDetails(SLUG)).resolves.toEqual({
          slug: SLUG,
          title: 'Video',
          status,
          duration_seconds: null,
          metadata: null,
          thumbnail_url: null,
        });
      });

      it('should refuse to stream and to download', async () => {
        await expect(service.getStreamUrl(SLUG)).rejects.toThrow(
          VideoNotReadyException,
        );
        await expect(service.getDownloadUrl(SLUG)).rejects.toThrow(
          VideoNotReadyException,
        );
        expect(storageService.signPublicReadUrl).not.toHaveBeenCalled();
      });
    },
  );

  it('should refuse an unknown slug', async () => {
    videoRepository.findOneBy.mockResolvedValue(null);

    await expect(service.getDetails(SLUG)).rejects.toThrow(
      VideoNotFoundException,
    );
    await expect(service.getStreamUrl(SLUG)).rejects.toThrow(
      VideoNotFoundException,
    );
    await expect(service.getDownloadUrl(SLUG)).rejects.toThrow(
      VideoNotFoundException,
    );
  });
});
