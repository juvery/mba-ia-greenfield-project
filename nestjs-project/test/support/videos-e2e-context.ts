import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../../src/app.module';
import type { Channel } from '../../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../../src/common/filters/validation-exception.filter';
import { StorageService } from '../../src/storage/storage.service';
import { cleanAllTables } from '../../src/test/create-test-data-source';
import { createUserWithChannel } from '../../src/test/create-user-with-channel';
import { cleanTestStorage } from '../../src/test/test-storage';
import { Video } from '../../src/videos/entities/video.entity';
import { VIDEO_PROCESSING_QUEUE } from '../../src/videos/video-processing.constants';

export interface TestMember {
  channel: Channel;
  /** Value of the Authorization header. */
  authorization: string;
}

/** Full application against the real database, queue and storage of Compose. */
export class VideosE2eContext {
  private constructor(
    readonly app: INestApplication<App>,
    readonly videoRepository: Repository<Video>,
    readonly queue: Queue,
    readonly storage: StorageService,
  ) {}

  static async create(): Promise<VideosE2eContext> {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();

    return new VideosE2eContext(
      app,
      app.get(DataSource).getRepository(Video),
      app.get(getQueueToken(VIDEO_PROCESSING_QUEUE), { strict: false }),
      app.get(StorageService, { strict: false }),
    );
  }

  get http(): ReturnType<typeof request> {
    return request(this.app.getHttpServer());
  }

  async clean(): Promise<void> {
    await cleanAllTables(this.app.get(DataSource));
    await cleanTestStorage();
    await this.queue.obliterate({ force: true });
  }

  async close(): Promise<void> {
    await this.clean();
    await this.app.close();
  }

  /** Confirmed user with a channel and a valid access token. */
  async createMember(nickname: string): Promise<TestMember> {
    const { user, channel } = await createUserWithChannel(
      this.app.get(DataSource),
      nickname,
    );
    const token = await this.app
      .get(JwtService, { strict: false })
      .signAsync({ sub: user.id, email: user.email });
    return { channel, authorization: `Bearer ${token}` };
  }
}

export function bodyOf<T>(response: { body: unknown }): T {
  return response.body as T;
}
