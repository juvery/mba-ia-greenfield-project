import { getQueueToken } from '@nestjs/bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { Queue } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../app.module';
import { Channel } from '../channels/entities/channel.entity';
import {
  UploadExpiredException,
  UploadIncompleteException,
} from '../common/exceptions/domain.exception';
import { StorageService } from '../storage/storage.service';
import { cleanAllTables } from '../test/create-test-data-source';
import { createUserWithChannel } from '../test/create-user-with-channel';
import { cleanTestStorage, listOpenUploads } from '../test/test-storage';
import { User } from '../users/entities/user.entity';
import { Video, VideoStatus } from './entities/video.entity';
import { VIDEO_PROCESSING_QUEUE } from './video-processing.constants';
import { VideoProcessingQueue } from './video-processing.queue';
import { VideoUploadsService } from './video-uploads.service';

const PART_SIZE = 64 * 1024 ** 2;

describe('VideoUploadsService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let service: VideoUploadsService;
  let queue: Queue;
  let owner: { user: User; channel: Channel };

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await module.init();
    dataSource = module.get(DataSource);
    videoRepository = dataSource.getRepository(Video);
    service = module.get(VideoUploadsService, { strict: false });
    queue = module.get(getQueueToken(VIDEO_PROCESSING_QUEUE), {
      strict: false,
    });
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    await cleanTestStorage();
    await queue.obliterate({ force: true });
    owner = await createUserWithChannel(dataSource, 'owner');
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await cleanTestStorage();
    await queue.obliterate({ force: true });
    await module.close();
  });

  async function startTwoParts(): Promise<string> {
    const { slug } = await service.start(owner.user.id, {
      filename: 'video.mp4',
      content_type: 'video/mp4',
      size_bytes: PART_SIZE + 10,
    });
    return slug;
  }

  async function sendPart(
    slug: string,
    partNumber: number,
    size: number,
  ): Promise<number> {
    const { parts } = await service.signParts(owner.user.id, slug, [
      partNumber,
    ]);
    const { status } = await fetch(parts[0].url, {
      method: 'PUT',
      body: new Uint8Array(size),
    });
    return status;
  }

  describe('start', () => {
    it('should save a draft in the channel of the user and open the upload', async () => {
      const upload = await service.start(owner.user.id, {
        filename: 'video.mp4',
        content_type: 'video/mp4',
        size_bytes: 1_000,
      });

      const video = await videoRepository.findOneByOrFail({
        slug: upload.slug,
      });
      expect(video).toMatchObject({
        channel_id: owner.channel.id,
        status: VideoStatus.DRAFT,
        title: 'video',
        original_filename: 'video.mp4',
        size_bytes: 1_000,
        video_key: `videos/${video.id}/original`,
      });
      expect(upload.upload_expires_at.getTime()).toBe(
        video.created_at.getTime() + 7 * 24 * 60 * 60 * 1000,
      );
      await expect(listOpenUploads(video.video_key)).resolves.toEqual([
        video.video_key,
      ]);
    });

    it('should leave no upload open when the draft cannot be saved', async () => {
      await expect(
        service.start(owner.user.id, {
          filename: 'video.mp4',
          content_type: 'video/mp4',
          size_bytes: 1_000,
          title: 'a'.repeat(256),
        }),
      ).rejects.toThrow();

      await expect(videoRepository.count()).resolves.toBe(0);
      await expect(listOpenUploads()).resolves.toEqual([]);
    });
  });

  describe('getProgress and signParts', () => {
    it('should resume an upload, sending only the missing part', async () => {
      const slug = await startTwoParts();
      await sendPart(slug, 1, PART_SIZE);

      const interrupted = await service.getProgress(owner.user.id, slug);
      const status = await sendPart(slug, 2, 10);
      const resumed = await service.getProgress(owner.user.id, slug);

      expect(interrupted.part_count).toBe(2);
      expect(interrupted.uploaded_parts).toEqual([
        { part_number: 1, size_bytes: PART_SIZE },
      ]);
      expect(status).toBe(200);
      expect(resumed.uploaded_parts).toEqual([
        { part_number: 1, size_bytes: PART_SIZE },
        { part_number: 2, size_bytes: 10 },
      ]);
    });

    it('should accept only the remaining size in the last part', async () => {
      const slug = await startTwoParts();

      await expect(sendPart(slug, 2, 11)).resolves.toBe(403);
      await expect(
        service.getProgress(owner.user.id, slug),
      ).resolves.toMatchObject({ uploaded_parts: [] });
    });

    it('should report an upload discarded by the storage as expired', async () => {
      const slug = await startTwoParts();
      await cleanTestStorage();

      await expect(service.getProgress(owner.user.id, slug)).rejects.toThrow(
        UploadExpiredException,
      );
    });
  });

  describe('complete', () => {
    async function startAndSend(): Promise<string> {
      const { slug } = await service.start(owner.user.id, {
        filename: 'video.mp4',
        content_type: 'video/mp4',
        size_bytes: 10,
      });
      await sendPart(slug, 1, 10);
      return slug;
    }

    it('should assemble the file, move to processing and enqueue the job', async () => {
      const slug = await startTwoParts();
      await sendPart(slug, 1, PART_SIZE);
      await sendPart(slug, 2, 10);

      await service.complete(owner.user.id, slug);

      const video = await videoRepository.findOneByOrFail({ slug });
      expect(video.status).toBe(VideoStatus.PROCESSING);
      await expect(
        module
          .get(StorageService, { strict: false })
          .getObjectSize(video.video_key),
      ).resolves.toBe(PART_SIZE + 10);
      const jobs = await queue.getJobs(['waiting']);
      expect(jobs.map((job) => job.id)).toEqual([video.id]);
    });

    it('should keep the draft when a part is missing', async () => {
      const slug = await startTwoParts();
      await sendPart(slug, 1, PART_SIZE);

      await expect(service.complete(owner.user.id, slug)).rejects.toThrow(
        UploadIncompleteException,
      );

      const video = await videoRepository.findOneByOrFail({ slug });
      expect(video.status).toBe(VideoStatus.DRAFT);
      await expect(queue.getWaitingCount()).resolves.toBe(0);
    });

    it('should put the job in the queue when repeated after a queue failure', async () => {
      const slug = await startAndSend();
      jest
        .spyOn(module.get(VideoProcessingQueue, { strict: false }), 'enqueue')
        .mockRejectedValueOnce(new Error('queue unavailable'));

      await expect(service.complete(owner.user.id, slug)).rejects.toThrow(
        'queue unavailable',
      );
      await service.complete(owner.user.id, slug);

      await expect(queue.getWaitingCount()).resolves.toBe(1);
    });

    it('should recover when the file was assembled but the status was not saved', async () => {
      const slug = await startAndSend();
      jest
        .spyOn(videoRepository, 'update')
        .mockRejectedValueOnce(new Error('database unavailable'));

      await expect(service.complete(owner.user.id, slug)).rejects.toThrow(
        'database unavailable',
      );
      await service.complete(owner.user.id, slug);

      const video = await videoRepository.findOneByOrFail({ slug });
      expect(video.status).toBe(VideoStatus.PROCESSING);
      await expect(queue.getWaitingCount()).resolves.toBe(1);
    });

    it('should create a single job for concurrent calls', async () => {
      for (let round = 0; round < 5; round++) {
        await queue.obliterate({ force: true });
        const slug = await startAndSend();

        await Promise.all([
          service.complete(owner.user.id, slug),
          service.complete(owner.user.id, slug),
        ]);

        const video = await videoRepository.findOneByOrFail({ slug });
        expect(video.status).toBe(VideoStatus.PROCESSING);
        await expect(queue.getWaitingCount()).resolves.toBe(1);
      }
    });
  });
});
