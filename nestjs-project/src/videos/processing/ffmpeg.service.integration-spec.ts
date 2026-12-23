import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import storageConfig from '../../config/storage.config';
import { StorageModule } from '../../storage/storage.module';
import { StorageService } from '../../storage/storage.service';
import { createSampleMedia, readImageSize } from '../../test/sample-media';
import { cleanTestStorage } from '../../test/test-storage';
import { InvalidMediaError } from './ffmpeg.errors';
import { FfmpegService } from './ffmpeg.service';

const HLS_PLAYLIST = `#EXTM3U
#EXT-X-TARGETDURATION:10
#EXTINF:10,
http://storage:9000/other.ts
#EXT-X-ENDLIST
`;

describe('FfmpegService (integration)', () => {
  let module: TestingModule;
  let storage: StorageService;
  let ffmpeg: FfmpegService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        StorageModule,
      ],
      providers: [FfmpegService],
    }).compile();
    storage = module.get(StorageService);
    ffmpeg = module.get(FfmpegService);
  });

  afterAll(async () => {
    await cleanTestStorage();
    await module.close();
  });

  async function store(content: Buffer): Promise<string> {
    await storage.putObject('tests/media', content, 'video/mp4');
    return storage.signInternalReadUrl('tests/media', 60);
  }

  it('should describe an MP4 with audio', async () => {
    const url = await store(createSampleMedia('video.mp4'));

    const { durationSeconds, metadata } = await ffmpeg.probe(url);

    expect(durationSeconds).toBeCloseTo(2, 0);
    expect(metadata).toMatchObject({
      width: 320,
      height: 240,
      video_codec: 'h264',
      audio_codec: 'aac',
      frame_rate: 30,
    });
    expect(metadata.bit_rate).toBeGreaterThan(0);
  });

  it.each([
    ['silent.mov', 'h264'],
    ['video.webm', 'vp9'],
  ] as const)('should accept %s', async (sample, codec) => {
    const url = await store(createSampleMedia(sample));

    const { metadata } = await ffmpeg.probe(url);

    expect(metadata.video_codec).toBe(codec);
    expect(metadata.audio_codec).toBeNull();
  });

  it('should give a rotated video the dimensions of its thumbnail', async () => {
    const url = await store(createSampleMedia('rotated.mp4'));

    const { durationSeconds, metadata } = await ffmpeg.probe(url);
    const thumbnail = await ffmpeg.extractThumbnail(url, durationSeconds);

    // The track itself is 320x240
    expect(metadata).toMatchObject({ width: 240, height: 320 });
    expect(readImageSize(thumbnail)).toEqual({ width: 240, height: 320 });
  });

  it.each(['video.mkv', 'video.avi', 'audio.mp4'] as const)(
    'should refuse %s as invalid media',
    async (sample) => {
      const url = await store(createSampleMedia(sample));

      await expect(ffmpeg.probe(url)).rejects.toThrow(InvalidMediaError);
    },
  );

  it.each([
    ['text', 'not a video'],
    ['an HLS playlist', HLS_PLAYLIST],
  ])('should refuse %s as invalid media', async (_case, content) => {
    const url = await store(Buffer.from(content));

    await expect(ffmpeg.probe(url)).rejects.toThrow(InvalidMediaError);
  });

  it.each([
    ['video.mp4', 2],
    ['short.mp4', 0.2],
  ] as const)('should extract a JPEG from %s', async (sample, duration) => {
    const url = await store(createSampleMedia(sample));

    const thumbnail = await ffmpeg.extractThumbnail(url, duration);

    expect(thumbnail.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  it.each([
    ['unreachable', 'http://storage:1/file'],
    ['answering 403', 'http://storage:9000/streamtube-test/private'],
  ])('should not blame the file when the storage is %s', async (_case, url) => {
    const failure: unknown = await ffmpeg.probe(url).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(InvalidMediaError);
  });
});
