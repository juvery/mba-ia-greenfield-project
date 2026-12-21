// Scenarios: specs/videos-stream.plan.md
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const CONTENT = Buffer.from('0123456789'.repeat(100));

describe('videos-stream', () => {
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
    context.createVideo(owner, { status: VideoStatus.READY }, CONTENT);

  // 1. Reprodução
  it('redireciona-para-o-storage: should redirect anyone to the storage', async () => {
    const { slug, video_key } = await createReady();

    const response = await context.http
      .get(`/videos/${slug}/stream`)
      .redirects(0)
      .expect(302);

    const location = new URL(response.headers.location);
    expect(location.origin).toBe(process.env.S3_PUBLIC_ENDPOINT);
    expect(location.pathname).toContain(video_key);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('entrega-so-o-trecho-pedido: should serve only the requested range', async () => {
    const { slug } = await createReady();
    const { headers } = await context.http
      .get(`/videos/${slug}/stream`)
      .redirects(0)
      .expect(302);

    const chunk = await fetch(headers.location, {
      headers: { Range: 'bytes=0-99' },
    });

    expect(chunk.status).toBe(206);
    expect(chunk.headers.get('content-range')).toBe('bytes 0-99/1000');
    expect(Buffer.from(await chunk.arrayBuffer())).toEqual(
      CONTENT.subarray(0, 100),
    );
  });

  it('nao-aplica-o-limite-global: should not limit the number of requests', async () => {
    const { slug } = await createReady();

    for (let call = 0; call < 11; call++) {
      await context.http.get(`/videos/${slug}/stream`).redirects(0).expect(302);
    }
  });

  // 2. Erros
  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
    'recusa-antes-de-pronto: should refuse a video in %s',
    async (status) => {
      const { slug } = await context.createVideo(owner, { status });

      const response = await context.http
        .get(`/videos/${slug}/stream`)
        .redirects(0)
        .expect(409);

      expect(response.body).toMatchObject({ error: 'VIDEO_NOT_READY' });
    },
  );

  it('slug-inexistente: should answer 404', async () => {
    const response = await context.http
      .get('/videos/aaaaaaaaaaa/stream')
      .expect(404);

    expect(response.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
