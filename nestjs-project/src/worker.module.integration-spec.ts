import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Queue } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { StorageService } from './storage/storage.service';
import { cleanAllTables } from './test/create-test-data-source';
import { createUserWithChannel } from './test/create-user-with-channel';
import { createVideo } from './test/create-video';
import { createSampleMedia } from './test/sample-media';
import { cleanTestStorage } from './test/test-storage';
import {
  Video,
  VideoFailureReason,
  VideoStatus,
} from './videos/entities/video.entity';
import { FfmpegService } from './videos/processing/ffmpeg.service';
import {
  PROCESS_VIDEO_JOB,
  VIDEO_PROCESSING_QUEUE,
} from './videos/video-processing.constants';
import { WorkerModule } from './worker.module';

describe('WorkerModule (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let queue: Queue;
  let storage: StorageService;
  let ffmpeg: FfmpegService;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    module = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();
    dataSource = module.get(DataSource);
    videoRepository = dataSource.getRepository(Video);
    queue = module.get(getQueueToken(VIDEO_PROCESSING_QUEUE), {
      strict: false,
    });
    storage = module.get(StorageService, { strict: false });
    ffmpeg = module.get(FfmpegService, { strict: false });
    await clean();
    await module.init();
  });

  afterEach(clean);

  afterAll(async () => {
    await cleanTestStorage();
    await module.close();
  });

  async function clean(): Promise<void> {
    jest.restoreAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    await queue.obliterate({ force: true });
    await cleanAllTables(dataSource);
  }

  /** Enqueues a video, with short waits, until it leaves `processing`. */
  async function processVideo(
    content: Buffer,
    contentType = 'video/mp4',
  ): Promise<Video> {
    const { channel } = await createUserWithChannel(dataSource, 'owner');
    const { id, video_key } = await createVideo(dataSource, channel.id, {
      status: VideoStatus.PROCESSING,
      content_type: contentType,
    });
    await storage.putObject(video_key, content, contentType);
    await queue.add(
      PROCESS_VIDEO_JOB,
      { video_id: id },
      {
        jobId: id,
        attempts: 3,
        backoff: { type: 'fixed', delay: 10 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );

    for (;;) {
      const video = await videoRepository.findOneByOrFail({ id });
      if (video.status !== VideoStatus.PROCESSING) return video;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  it('should take a valid video from processing to ready', async () => {
    const video = await processVideo(createSampleMedia('video.mp4'));

    expect(video.status).toBe(VideoStatus.READY);
    expect(video.duration_seconds).toBeCloseTo(2, 0);
    await expect(
      storage.getObjectSize(video.thumbnail_key!),
    ).resolves.toBeGreaterThan(0);
  });

  it.each([
    ['silent.mov', 'video/quicktime'],
    ['video.webm', 'video/webm'],
  ] as const)('should accept %s declared as %s', async (sample, type) => {
    const video = await processVideo(createSampleMedia(sample), type);

    expect(video.status).toBe(VideoStatus.READY);
  });

  it.each([
    ['video.webm', 'video/mp4'],
    ['video.mp4', 'video/webm'],
  ] as const)(
    'should refuse %s declared as %s in a single attempt',
    async (sample, type) => {
      const probe = jest.spyOn(ffmpeg, 'probe');

      const video = await processVideo(createSampleMedia(sample), type);

      expect(video.status).toBe(VideoStatus.ERROR);
      expect(video.failure_reason).toBe(VideoFailureReason.INVALID_MEDIA);
      expect(probe).toHaveBeenCalledTimes(1);
    },
  );

  it('should refuse invalid media in a single attempt', async () => {
    const probe = jest.spyOn(ffmpeg, 'probe');

    const video = await processVideo(Buffer.from('not a video'));

    expect(video.status).toBe(VideoStatus.ERROR);
    expect(video.failure_reason).toBe(VideoFailureReason.INVALID_MEDIA);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('should become ready when a transient failure goes away', async () => {
    const probe = jest
      .spyOn(ffmpeg, 'probe')
      .mockRejectedValueOnce(new Error('storage unavailable'))
      .mockRejectedValueOnce(new Error('storage unavailable'));

    const video = await processVideo(createSampleMedia('video.mp4'));

    expect(video.status).toBe(VideoStatus.READY);
    expect(video.failure_reason).toBeNull();
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it('should end in error after 3 failed attempts', async () => {
    const probe = jest
      .spyOn(ffmpeg, 'probe')
      .mockRejectedValue(new Error('storage unavailable'));

    const video = await processVideo(createSampleMedia('video.mp4'));

    expect(video.status).toBe(VideoStatus.ERROR);
    expect(video.failure_reason).toBe(VideoFailureReason.PROCESSING_FAILED);
    expect(probe).toHaveBeenCalledTimes(3);
  });
});
