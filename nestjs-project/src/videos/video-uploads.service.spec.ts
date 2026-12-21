import { QueryFailedError, Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from './entities/video.entity';
import { StartUploadInput, VideoUploadsService } from './video-uploads.service';

const CREATED_AT = new Date('2026-12-21T12:00:00Z');
const USER_ID = 'user-id';

const input: StartUploadInput = {
  filename: 'aula 01.mp4',
  content_type: 'video/mp4',
  size_bytes: 1_000,
};

function slugCollision(): QueryFailedError {
  return Object.assign(new QueryFailedError('INSERT', [], new Error()), {
    code: '23505',
    detail: 'Key (slug)=(abc) already exists.',
  });
}

describe('VideoUploadsService', () => {
  const videoRepository = {
    create: jest.fn(),
    insert: jest.fn(),
  };
  const channelsService = { findByUserId: jest.fn() };
  const storageService = {
    createMultipartUpload: jest.fn(),
    abortMultipartUpload: jest.fn(),
  };
  let service: VideoUploadsService;

  beforeEach(() => {
    jest.resetAllMocks();
    videoRepository.create.mockImplementation((video: Partial<Video>) => ({
      ...video,
      created_at: CREATED_AT,
    }));
    channelsService.findByUserId.mockResolvedValue({ id: 'channel-id' });
    storageService.createMultipartUpload.mockResolvedValue('upload-id');
    service = new VideoUploadsService(
      videoRepository as unknown as Repository<Video>,
      channelsService as unknown as ChannelsService,
      storageService as unknown as StorageService,
    );
  });

  describe('start', () => {
    it('should describe the upload and expire it 7 days after the start', async () => {
      const upload = await service.start(USER_ID, input);

      expect(upload).toEqual({
        slug: expect.stringMatching(/^[A-Za-z0-9_-]{11}$/) as string,
        title: 'aula 01',
        status: VideoStatus.DRAFT,
        part_size_bytes: 67_108_864,
        part_count: 1,
        upload_expires_at: new Date('2026-12-28T12:00:00Z'),
      });
    });

    it('should prefer the given title over the file name', async () => {
      const upload = await service.start(USER_ID, { ...input, title: 'Intro' });

      expect(upload.title).toBe('Intro');
    });

    it('should try another slug when the first one is taken', async () => {
      videoRepository.insert.mockRejectedValueOnce(slugCollision());

      const upload = await service.start(USER_ID, input);

      const [[first], [second]] = videoRepository.insert.mock.calls as [
        [Video],
        [Video],
      ];
      expect(second.slug).not.toBe(first.slug);
      expect(second.id).toBe(first.id);
      expect(upload.slug).toBe(second.slug);
      expect(storageService.abortMultipartUpload).not.toHaveBeenCalled();
    });

    it('should give up after 5 slug collisions', async () => {
      videoRepository.insert.mockRejectedValue(slugCollision());

      await expect(service.start(USER_ID, input)).rejects.toThrow(
        QueryFailedError,
      );
      expect(videoRepository.insert).toHaveBeenCalledTimes(5);
    });

    it('should abort the upload and keep the original error when saving fails', async () => {
      const failure = new Error('database unavailable');
      videoRepository.insert.mockRejectedValue(failure);
      storageService.abortMultipartUpload.mockRejectedValue(
        new Error('storage unavailable'),
      );

      await expect(service.start(USER_ID, input)).rejects.toBe(failure);
      expect(videoRepository.insert).toHaveBeenCalledTimes(1);
      expect(storageService.abortMultipartUpload).toHaveBeenCalledWith(
        expect.stringMatching(/^videos\/[0-9a-f-]{36}\/original$/),
        'upload-id',
      );
    });
  });
});
