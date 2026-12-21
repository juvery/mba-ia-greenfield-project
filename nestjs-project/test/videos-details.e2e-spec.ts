// Scenarios: specs/videos-details.plan.md
import type { VideoDetailsDto } from '../src/videos/dto/video-details.dto';
import {
  VideoFailureReason,
  VideoStatus,
} from '../src/videos/entities/video.entity';
import {
  bodyOf,
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const metadata = {
  container: 'mov,mp4,m4a,3gp,3g2,mj2',
  width: 320,
  height: 240,
  video_codec: 'h264',
  audio_codec: null,
  frame_rate: 30,
  bit_rate: null,
};

describe('videos-details', () => {
  let context: VideosE2eContext;
  let owner: TestMember;

  beforeAll(async () => {
    context = await VideosE2eContext.create();
  });

  beforeEach(async () => {
    await context.clean();
    owner = await context.createMember('owner');
  });

  afterAll(async () => {
    await context.close();
  });

  const createReady = () =>
    context.createVideo(owner, {
      status: VideoStatus.READY,
      title: 'Aula',
      duration_seconds: 2.5,
      metadata,
      thumbnail_key: 'tests/thumbnail.jpg',
    });

  // 1. Consulta pública
  it('mostra-video-pronto: should show a ready video to anyone', async () => {
    const thumbnail = Buffer.from('jpeg');
    await context.storage.putObject(
      'tests/thumbnail.jpg',
      thumbnail,
      'image/jpeg',
    );
    const { slug } = await createReady();

    const response = await context.http.get(`/videos/${slug}`).expect(200);

    const { thumbnail_url, ...details } = bodyOf<VideoDetailsDto>(response);
    expect(details).toEqual({
      slug,
      title: 'Aula',
      status: 'ready',
      duration_seconds: 2.5,
      metadata,
    });

    const image = await fetch(thumbnail_url!);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await image.arrayBuffer())).toEqual(thumbnail);
  });

  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
    'mostra-so-o-status-antes-de-pronto: should show only title and status in %s',
    async (status) => {
      const { slug } = await context.createVideo(owner, {
        status,
        title: 'Aula',
      });

      const response = await context.http.get(`/videos/${slug}`).expect(200);

      expect(response.body).toEqual({
        slug,
        title: 'Aula',
        status,
        duration_seconds: null,
        metadata: null,
        thumbnail_url: null,
      });
    },
  );

  it('nao-expoe-dados-internos: should show only the documented fields', async () => {
    const ready = await createReady();
    const failed = await context.createVideo(owner, {
      status: VideoStatus.ERROR,
      failure_reason: VideoFailureReason.INVALID_MEDIA,
    });

    for (const { slug } of [ready, failed]) {
      const response = await context.http.get(`/videos/${slug}`).expect(200);

      expect(Object.keys(bodyOf<object>(response)).sort()).toEqual([
        'duration_seconds',
        'metadata',
        'slug',
        'status',
        'thumbnail_url',
        'title',
      ]);
    }
  });

  // 2. Erros
  it('slug-inexistente: should answer 404', async () => {
    const response = await context.http.get('/videos/aaaaaaaaaaa').expect(404);

    expect(response.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
