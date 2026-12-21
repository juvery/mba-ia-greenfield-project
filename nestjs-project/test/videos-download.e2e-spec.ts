// Scenarios: specs/videos-download.plan.md
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const CONTENT = Buffer.from('0123456789'.repeat(100));

describe('videos-download', () => {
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
    context.createVideo(
      owner,
      {
        status: VideoStatus.READY,
        original_filename: 'aula de introdução.mp4',
      },
      CONTENT,
    );

  // 1. Download
  it('redireciona-para-o-storage: should redirect anyone to the storage', async () => {
    const { slug, video_key } = await createReady();

    const response = await context.http
      .get(`/videos/${slug}/download`)
      .redirects(0)
      .expect(302);

    const location = new URL(response.headers.location);
    expect(location.origin).toBe(process.env.S3_PUBLIC_ENDPOINT);
    expect(location.pathname).toContain(video_key);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('entrega-o-arquivo-original: should deliver the same file with its name', async () => {
    const { slug } = await createReady();
    const { headers } = await context.http
      .get(`/videos/${slug}/download`)
      .redirects(0)
      .expect(302);

    const file = await fetch(headers.location);

    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(file.headers.get('content-disposition')).toContain(
      "filename*=UTF-8''aula%20de%20introdu%C3%A7%C3%A3o.mp4",
    );
    expect(Buffer.from(await file.arrayBuffer())).toEqual(CONTENT);
  });

  // 2. Erros
  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
    'recusa-antes-de-pronto: should refuse a video in %s',
    async (status) => {
      const { slug } = await context.createVideo(owner, { status });

      const response = await context.http
        .get(`/videos/${slug}/download`)
        .redirects(0)
        .expect(409);

      expect(response.body).toMatchObject({ error: 'VIDEO_NOT_READY' });
    },
  );

  it('slug-inexistente: should answer 404', async () => {
    const response = await context.http
      .get('/videos/aaaaaaaaaaa/download')
      .expect(404);

    expect(response.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
