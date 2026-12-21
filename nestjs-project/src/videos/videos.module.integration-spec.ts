import { getQueueToken } from '@nestjs/bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { Queue } from 'bullmq';
import { AppModule } from '../app.module';
import { VIDEO_PROCESSING_QUEUE } from './video-processing.constants';
import { VideoProcessingQueue } from './video-processing.queue';

describe('VideosModule (integration)', () => {
  let module: TestingModule;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await module.init();
  });

  afterAll(async () => {
    await module.close();
  });

  it('should provide the queue producer', () => {
    expect(module.get(VideoProcessingQueue, { strict: false })).toBeInstanceOf(
      VideoProcessingQueue,
    );
  });

  it('should not register a queue consumer in the API', async () => {
    const queue = module.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE), {
      strict: false,
    });

    await expect(queue.getWorkersCount()).resolves.toBe(0);
  });
});
