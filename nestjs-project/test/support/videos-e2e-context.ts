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
import { createVideo } from '../../src/test/create-video';
import { cleanTestStorage } from '../../src/test/test-storage';
import type { StartedUploadDto } from '../../src/videos/dto/started-upload.dto';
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

  /** Starts an upload through the API and returns the slug of the draft. */
  async startUpload(member: TestMember, sizeBytes: number): Promise<string> {
    const response = await this.http
      .post('/videos')
      .set('Authorization', member.authorization)
      .send({
        filename: 'video.mp4',
        content_type: 'video/mp4',
        size_bytes: sizeBytes,
      })
      .expect(201);
    return bodyOf<StartedUploadDto>(response).slug;
  }

  /** Sends one part to the storage, as a client would. */
  async sendPart(
    slug: string,
    partNumber: number,
    body: Buffer,
  ): Promise<void> {
    const { video_key, upload_id } = await this.videoRepository.findOneOrFail({
      where: { slug },
      select: { id: true, video_key: true, upload_id: true },
    });
    const url = await this.storage.signPartUrl({
      key: video_key,
      uploadId: upload_id,
      partNumber,
      sizeBytes: body.length,
      expiresInSeconds: 60,
    });
    const { status } = await fetch(url, {
      method: 'PUT',
      body: new Uint8Array(body),
    });
    if (status !== 200) throw new Error(`Storage answered ${status}`);
  }

  /** Saves a video in the given state, without upload nor processing. */
  async createVideo(
    member: TestMember,
    overrides: Partial<Video>,
    content?: Buffer,
  ): Promise<Video> {
    const video = await createVideo(
      this.app.get(DataSource),
      member.channel.id,
      overrides,
    );
    if (content) {
      await this.storage.putObject(video.video_key, content, 'video/mp4');
    }
    return video;
  }

  /** Pretends the upload started 7 days and 1 minute ago. */
  async expireUpload(slug: string): Promise<void> {
    await this.videoRepository.query(
      `UPDATE videos SET created_at = created_at - INTERVAL '7 days 1 minute' WHERE slug = $1`,
      [slug],
    );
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
