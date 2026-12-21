import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { VerificationToken } from '../../auth/entities/verification-token.entity';
import { Channel } from '../../channels/entities/channel.entity';
import storageConfig from '../../config/storage.config';
import { StorageModule } from '../../storage/storage.module';
import { StorageService } from '../../storage/storage.service';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { createUserWithChannel } from '../../test/create-user-with-channel';
import { createVideo } from '../../test/create-video';
import { createSampleMedia } from '../../test/sample-media';
import { cleanTestStorage } from '../../test/test-storage';
import { User } from '../../users/entities/user.entity';
import {
  Video,
  VideoFailureReason,
  VideoStatus,
} from '../entities/video.entity';
import { FfmpegService } from './ffmpeg.service';
import { VideoProcessingService } from './video-processing.service';

const ALL_ENTITIES = [User, Channel, Video, RefreshToken, VerificationToken];

describe('VideoProcessingService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let storage: StorageService;
  let service: VideoProcessingService;
  let video: Video;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES, { synchronize: false });
    await dataSource.initialize();
    videoRepository = dataSource.getRepository(Video);
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        StorageModule,
      ],
      providers: [
        VideoProcessingService,
        FfmpegService,
        { provide: getRepositoryToken(Video), useValue: videoRepository },
      ],
    }).compile();
    storage = module.get(StorageService);
    service = module.get(VideoProcessingService);
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    const { channel } = await createUserWithChannel(dataSource, 'owner');
    video = await createVideo(dataSource, channel.id, {
      status: VideoStatus.PROCESSING,
    });
    await storage.putObject(
      video.video_key,
      createSampleMedia('video.mp4'),
      'video/mp4',
    );
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await cleanTestStorage();
    await module.close();
    await dataSource.destroy();
  });

  it('should make the video ready with metadata and thumbnail', async () => {
    await service.process(video.id);

    const processed = await videoRepository.findOneByOrFail({ id: video.id });
    expect(processed).toMatchObject({
      status: VideoStatus.READY,
      thumbnail_key: `videos/${video.id}/thumbnail.jpg`,
      failure_reason: null,
      metadata: { width: 320, height: 240, video_codec: 'h264' },
    });
    expect(processed.duration_seconds).toBeCloseTo(2, 0);

    const thumbnail = await fetch(
      await storage.signInternalReadUrl(processed.thumbnail_key!, 60),
    );
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get('content-type')).toBe('image/jpeg');
  });

  it('should not change a video that is already ready', async () => {
    await service.process(video.id);
    const before = await videoRepository.findOneByOrFail({ id: video.id });

    await service.process(video.id);
    await service.markAsFailed(video.id, VideoFailureReason.PROCESSING_FAILED);

    await expect(
      videoRepository.findOneByOrFail({ id: video.id }),
    ).resolves.toEqual(before);
  });

  it('should store the reason of a failure', async () => {
    await service.markAsFailed(video.id, VideoFailureReason.INVALID_MEDIA);

    await expect(
      videoRepository.findOneByOrFail({ id: video.id }),
    ).resolves.toMatchObject({
      status: VideoStatus.ERROR,
      failure_reason: VideoFailureReason.INVALID_MEDIA,
    });
  });
});
