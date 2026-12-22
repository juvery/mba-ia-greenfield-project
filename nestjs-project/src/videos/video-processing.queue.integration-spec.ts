import { randomUUID } from 'node:crypto';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { Queue, Worker } from 'bullmq';
import queueConfig from '../config/queue.config';
import { QueueModule } from '../queue/queue.module';
import {
  type ProcessVideoJobData,
  VIDEO_PROCESSING_QUEUE,
} from './video-processing.constants';
import { VideoProcessingQueue } from './video-processing.queue';

async function createQueueModule(): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [queueConfig] }),
      QueueModule,
      BullModule.registerQueue({ name: VIDEO_PROCESSING_QUEUE }),
    ],
    providers: [VideoProcessingQueue],
  }).compile();
}

describe('VideoProcessingQueue (integration)', () => {
  let module: TestingModule;
  let queue: Queue;
  let videoProcessingQueue: VideoProcessingQueue;

  beforeAll(async () => {
    module = await createQueueModule();
    queue = module.get(getQueueToken(VIDEO_PROCESSING_QUEUE));
    videoProcessingQueue = module.get(VideoProcessingQueue);
  });

  beforeEach(async () => {
    await queue.obliterate({ force: true });
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await module.close();
  });

  it('should create a job identified by the video, with retries', async () => {
    const videoId = randomUUID();

    await videoProcessingQueue.enqueue(videoId);

    const jobs = await queue.getJobs(['waiting']);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].id).toBe(videoId);
    expect(jobs[0].name).toBe('video.process');
    expect(jobs[0].data).toEqual({ video_id: videoId });
    expect(jobs[0].opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
    });
  });

  it('should keep a single job when the same video is enqueued twice', async () => {
    const videoId = randomUUID();

    await videoProcessingQueue.enqueue(videoId);
    await videoProcessingQueue.enqueue(videoId);

    await expect(queue.getWaitingCount()).resolves.toBe(1);
  });

  it('should accept the same video again after its job finishes', async () => {
    const videoId = randomUUID();
    const { host, port, prefix } = queueConfig();
    await videoProcessingQueue.enqueue(videoId);
    const worker = new Worker(VIDEO_PROCESSING_QUEUE, () => Promise.resolve(), {
      connection: { host, port },
      prefix,
    });
    await new Promise((resolve) => worker.once('completed', resolve));
    await worker.close();

    await videoProcessingQueue.enqueue(videoId);

    await expect(queue.getWaitingCount()).resolves.toBe(1);
  });

  it('should fail instead of waiting forever when Redis is unavailable', async () => {
    const stuckQueue = { add: () => new Promise(() => undefined) };
    const producer = new VideoProcessingQueue(
      stuckQueue as unknown as Queue<ProcessVideoJobData>,
    );
    jest.useFakeTimers();

    const result = expect(producer.enqueue(randomUUID())).rejects.toThrow(
      'Timed out',
    );
    jest.advanceTimersByTime(5_000);
    await result;

    jest.useRealTimers();
  });
});
