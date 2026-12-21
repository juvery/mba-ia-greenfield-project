// Scenarios: specs/videos-upload-complete.plan.md
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const PART_SIZE = 64 * 1024 ** 2;

describe('videos-upload-complete', () => {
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

  const complete = (slug: string, member = owner) =>
    context.http
      .post(`/videos/${slug}/upload/complete`)
      .set('Authorization', member.authorization);

  async function sendWholeFile(): Promise<string> {
    const slug = await context.startUpload(owner, 10);
    await context.sendPart(slug, 1, Buffer.alloc(10));
    return slug;
  }

  // 1. Conclusão
  it('conclui-e-enfileira: should move to processing and enqueue the job', async () => {
    const slug = await sendWholeFile();

    const response = await complete(slug).expect(202);

    const video = await context.videoRepository.findOneByOrFail({ slug });
    const jobs = await context.queue.getJobs(['waiting']);
    expect(response.body).toEqual({
      slug,
      title: 'video',
      status: 'processing',
    });
    expect(video.status).toBe(VideoStatus.PROCESSING);
    expect(jobs.map((job) => job.id)).toEqual([video.id]);
  });

  it('pode-ser-repetida: should accept the same call again', async () => {
    const slug = await sendWholeFile();

    await complete(slug).expect(202);
    await complete(slug).expect(202);

    await expect(context.queue.getWaitingCount()).resolves.toBe(1);
  });

  // 2. Erros
  it('recusa-parte-faltando: should keep the draft when a part is missing', async () => {
    const slug = await context.startUpload(owner, PART_SIZE + 10);
    await context.sendPart(slug, 1, Buffer.alloc(PART_SIZE));

    const response = await complete(slug).expect(409);

    const video = await context.videoRepository.findOneByOrFail({ slug });
    expect(response.body).toMatchObject({ error: 'UPLOAD_INCOMPLETE' });
    expect(video.status).toBe(VideoStatus.DRAFT);
    await expect(context.queue.getWaitingCount()).resolves.toBe(0);
  });

  it('recusa-video-ja-processado: should refuse a video that is ready', async () => {
    const slug = await sendWholeFile();
    await context.videoRepository.update(
      { slug },
      { status: VideoStatus.READY },
    );

    const response = await complete(slug).expect(409);

    expect(response.body).toMatchObject({ error: 'UPLOAD_ALREADY_COMPLETED' });
  });

  it('recusa-outro-canal: should refuse a user of another channel', async () => {
    const slug = await sendWholeFile();
    const other = await context.createMember('other');

    const response = await complete(slug, other).expect(403);

    expect(response.body).toMatchObject({ error: 'NOT_VIDEO_OWNER' });
  });

  it('recusa-upload-indisponivel: should refuse unknown and expired uploads', async () => {
    const slug = await sendWholeFile();
    await context.expireUpload(slug);

    const unknown = await complete('aaaaaaaaaaa').expect(404);
    const expired = await complete(slug).expect(410);

    expect(unknown.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
    expect(expired.body).toMatchObject({ error: 'UPLOAD_EXPIRED' });
  });

  it('exige-token: should refuse an anonymous request', async () => {
    const slug = await sendWholeFile();

    await context.http.post(`/videos/${slug}/upload/complete`).expect(401);
  });
});
