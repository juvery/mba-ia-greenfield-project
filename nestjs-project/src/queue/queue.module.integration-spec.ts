import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import queueConfig from '../config/queue.config';
import { QueueModule } from './queue.module';

describe('QueueModule (integration)', () => {
  it('should connect registered queues to Redis with the configured prefix', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [queueConfig] }),
        QueueModule,
        BullModule.registerQueue({ name: 'sample' }),
      ],
    }).compile();
    const queue = module.get<Queue>(getQueueToken('sample'));

    await queue.waitUntilReady();

    expect(queue.opts.prefix).toBe('streamtube-test');
    await expect(queue.getJobCounts()).resolves.toMatchObject({ waiting: 0 });
    await module.close();
  });
});
