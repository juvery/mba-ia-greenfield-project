import { Logger } from '@nestjs/common';
import { QueryFailedError, Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import {
  InvalidPartNumberException,
  NotVideoOwnerException,
  UploadAlreadyCompletedException,
  UploadExpiredException,
  UploadIncompleteException,
  VideoNotFoundException,
} from '../common/exceptions/domain.exception';
import { MultipartUploadNotFoundError } from '../storage/storage.errors';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from './entities/video.entity';
import { VideoProcessingQueue } from './video-processing.queue';
import { StartUploadInput, VideoUploadsService } from './video-uploads.service';

const CREATED_AT = new Date('2026-12-21T12:00:00Z');
const USER_ID = 'user-id';

const input: StartUploadInput = {
  filename: 'aula 01.mp4',
  content_type: 'video/mp4',
  size_bytes: 1_000,
};

const SLUG = 'abcdefghijk';
const PART_SIZE = 64 * 1024 ** 2;
const DAY_MS = 24 * 60 * 60 * 1000;

function buildVideo(overrides: Partial<Video> = {}): Partial<Video> {
  return {
    id: 'video-id',
    slug: SLUG,
    title: 'Video',
    status: VideoStatus.DRAFT,
    size_bytes: PART_SIZE + 1,
    video_key: 'videos/video-id/original',
    upload_id: 'upload-id',
    created_at: new Date(),
    channel: { id: 'channel-id', user_id: USER_ID } as Video['channel'],
    ...overrides,
  };
}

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
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const channelsService = { findByUserId: jest.fn() };
  const storageService = {
    createMultipartUpload: jest.fn(),
    abortMultipartUpload: jest.fn(),
    listParts: jest.fn(),
    signPartUrl: jest.fn(),
    completeMultipartUpload: jest.fn(),
    getObjectSize: jest.fn(),
  };
  const videoProcessingQueue = { enqueue: jest.fn() };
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
      videoProcessingQueue as unknown as VideoProcessingQueue,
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
      jest.spyOn(Logger.prototype, 'error').mockReturnValue(undefined);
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

  describe('getProgress and signParts', () => {
    beforeEach(() => {
      storageService.listParts.mockResolvedValue([]);
      storageService.signPartUrl.mockImplementation(
        ({ partNumber }: { partNumber: number }) =>
          Promise.resolve(`http://storage/${partNumber}`),
      );
    });

    const operations: [string, () => Promise<unknown>][] = [
      ['getProgress', () => service.getProgress(USER_ID, SLUG)],
      ['signParts', () => service.signParts(USER_ID, SLUG, [1])],
    ];

    describe.each(operations)('%s', (_name, operation) => {
      it('should refuse an unknown slug', async () => {
        videoRepository.findOne.mockResolvedValue(null);

        await expect(operation()).rejects.toThrow(VideoNotFoundException);
      });

      it('should refuse a video of another channel', async () => {
        videoRepository.findOne.mockResolvedValue(
          buildVideo({
            channel: { id: 'other', user_id: 'other' } as Video['channel'],
          }),
        );

        await expect(operation()).rejects.toThrow(NotVideoOwnerException);
      });

      it.each([VideoStatus.PROCESSING, VideoStatus.READY, VideoStatus.ERROR])(
        'should refuse a video in %s',
        async (status) => {
          videoRepository.findOne.mockResolvedValue(buildVideo({ status }));

          await expect(operation()).rejects.toThrow(
            UploadAlreadyCompletedException,
          );
        },
      );

      it('should refuse a draft started 7 days ago without asking the storage', async () => {
        videoRepository.findOne.mockResolvedValue(
          buildVideo({ created_at: new Date(Date.now() - 7 * DAY_MS) }),
        );

        await expect(operation()).rejects.toThrow(UploadExpiredException);
        expect(storageService.listParts).not.toHaveBeenCalled();
      });

      it('should report an upload discarded by the storage as expired', async () => {
        videoRepository.findOne.mockResolvedValue(buildVideo());
        storageService.listParts.mockRejectedValue(
          new MultipartUploadNotFoundError('key'),
        );

        await expect(operation()).rejects.toThrow(UploadExpiredException);
      });

      it('should let other storage failures through', async () => {
        const failure = new Error('storage unavailable');
        videoRepository.findOne.mockResolvedValue(buildVideo());
        storageService.listParts.mockRejectedValue(failure);

        await expect(operation()).rejects.toBe(failure);
      });
    });

    it('should sign the exact size of each part for 1 hour', async () => {
      videoRepository.findOne.mockResolvedValue(buildVideo());
      const before = Date.now();

      const result = await service.signParts(USER_ID, SLUG, [2, 1]);

      expect(result.parts).toEqual([
        { part_number: 2, url: 'http://storage/2', size_bytes: 1 },
        { part_number: 1, url: 'http://storage/1', size_bytes: PART_SIZE },
      ]);
      expect(storageService.signPartUrl).toHaveBeenCalledWith({
        key: 'videos/video-id/original',
        uploadId: 'upload-id',
        partNumber: 2,
        sizeBytes: 1,
        expiresInSeconds: 3600,
      });
      expect(result.urls_expire_at.getTime() - before).toBeGreaterThanOrEqual(
        3_600_000,
      );
    });

    it('should refuse a part beyond the end of the file', async () => {
      videoRepository.findOne.mockResolvedValue(buildVideo());

      await expect(service.signParts(USER_ID, SLUG, [1, 3])).rejects.toThrow(
        InvalidPartNumberException,
      );
      expect(storageService.signPartUrl).not.toHaveBeenCalled();
    });
  });

  describe('complete', () => {
    const parts = [
      { partNumber: 1, sizeBytes: PART_SIZE, etag: '"1"' },
      { partNumber: 2, sizeBytes: 1, etag: '"2"' },
    ];

    beforeEach(() => {
      videoRepository.findOne.mockResolvedValue(buildVideo());
      storageService.listParts.mockResolvedValue(parts);
      storageService.getObjectSize.mockResolvedValue(PART_SIZE + 1);
    });

    it('should assemble the file, change the status and only then enqueue', async () => {
      const result = await service.complete(USER_ID, SLUG);

      expect(result).toEqual({
        slug: SLUG,
        title: 'Video',
        status: VideoStatus.PROCESSING,
      });
      expect(videoRepository.update).toHaveBeenCalledWith(
        { id: 'video-id', status: VideoStatus.DRAFT },
        { status: VideoStatus.PROCESSING },
      );
      expect(videoProcessingQueue.enqueue).toHaveBeenCalledWith('video-id');
      const [assembled] =
        storageService.completeMultipartUpload.mock.invocationCallOrder;
      const [updated] = videoRepository.update.mock.invocationCallOrder;
      const [enqueued] = videoProcessingQueue.enqueue.mock.invocationCallOrder;
      expect(assembled).toBeLessThan(updated);
      expect(updated).toBeLessThan(enqueued);
    });

    it('should only enqueue again when the video is already processing', async () => {
      videoRepository.findOne.mockResolvedValue(
        buildVideo({
          status: VideoStatus.PROCESSING,
          created_at: new Date(Date.now() - 30 * DAY_MS),
        }),
      );

      await service.complete(USER_ID, SLUG);

      expect(storageService.listParts).not.toHaveBeenCalled();
      expect(videoRepository.update).not.toHaveBeenCalled();
      expect(videoProcessingQueue.enqueue).toHaveBeenCalledWith('video-id');
    });

    it.each([VideoStatus.READY, VideoStatus.ERROR])(
      'should refuse a video in %s',
      async (status) => {
        videoRepository.findOne.mockResolvedValue(buildVideo({ status }));

        await expect(service.complete(USER_ID, SLUG)).rejects.toThrow(
          UploadAlreadyCompletedException,
        );
        expect(videoProcessingQueue.enqueue).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['a part is missing', [parts[0]]],
      ['a part has the wrong size', [parts[0], { ...parts[1], sizeBytes: 2 }]],
      [
        'the parts are not consecutive',
        [parts[0], { ...parts[1], partNumber: 3 }],
      ],
    ])('should refuse when %s', async (_reason, uploaded) => {
      storageService.listParts.mockResolvedValue(uploaded);

      await expect(service.complete(USER_ID, SLUG)).rejects.toThrow(
        UploadIncompleteException,
      );
      expect(storageService.completeMultipartUpload).not.toHaveBeenCalled();
      expect(videoRepository.update).not.toHaveBeenCalled();
    });

    it('should go on when an earlier call had already assembled the file', async () => {
      storageService.listParts.mockRejectedValue(
        new MultipartUploadNotFoundError('key'),
      );

      await service.complete(USER_ID, SLUG);

      expect(videoRepository.update).toHaveBeenCalledTimes(1);
      expect(videoProcessingQueue.enqueue).toHaveBeenCalledTimes(1);
    });

    it('should report as expired when neither the upload nor the file exist', async () => {
      storageService.listParts.mockRejectedValue(
        new MultipartUploadNotFoundError('key'),
      );
      storageService.getObjectSize.mockResolvedValue(null);

      await expect(service.complete(USER_ID, SLUG)).rejects.toThrow(
        UploadExpiredException,
      );
      expect(videoRepository.update).not.toHaveBeenCalled();
    });
  });
});
