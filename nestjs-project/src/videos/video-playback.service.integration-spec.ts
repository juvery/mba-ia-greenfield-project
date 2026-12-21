import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { StorageService } from '../storage/storage.service';
import { cleanAllTables } from '../test/create-test-data-source';
import { createUserWithChannel } from '../test/create-user-with-channel';
import { createVideo } from '../test/create-video';
import { cleanTestStorage } from '../test/test-storage';
import { Video, VideoStatus } from './entities/video.entity';
import { VideoPlaybackService } from './video-playback.service';

const CONTENT = Buffer.from('0123456789'.repeat(20));
const THUMBNAIL = Buffer.from('jpeg');

describe('VideoPlaybackService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let service: VideoPlaybackService;
  let video: Video;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await module.init();
    dataSource = module.get(DataSource);
    service = module.get(VideoPlaybackService, { strict: false });
    const storage = module.get(StorageService, { strict: false });

    await cleanAllTables(dataSource);
    const { channel } = await createUserWithChannel(dataSource, 'owner');
    video = await createVideo(dataSource, channel.id, {
      status: VideoStatus.READY,
      original_filename: 'aula de introdução.mp4',
      thumbnail_key: 'tests/thumbnail.jpg',
    });
    await storage.putObject(video.video_key, CONTENT, 'video/mp4');
    await storage.putObject('tests/thumbnail.jpg', THUMBNAIL, 'image/jpeg');
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await cleanTestStorage();
    await module.close();
  });

  it('should give a thumbnail address that returns the image', async () => {
    const { thumbnail_url } = await service.getDetails(video.slug);

    const response = await fetch(thumbnail_url!);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(THUMBNAIL);
  });

  it('should give a stream address that serves only the requested range', async () => {
    const url = await service.getStreamUrl(video.slug);

    const response = await fetch(url, { headers: { Range: 'bytes=10-19' } });

    expect(response.status).toBe(206);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    await expect(response.text()).resolves.toBe('0123456789');
  });

  it('should give a download address with the original file name', async () => {
    const url = await service.getDownloadUrl(video.slug);

    const response = await fetch(url);

    expect(response.headers.get('content-disposition')).toContain(
      "filename*=UTF-8''aula%20de%20introdu%C3%A7%C3%A3o.mp4",
    );
    expect(Buffer.from(await response.arrayBuffer())).toEqual(CONTENT);
  });
});
