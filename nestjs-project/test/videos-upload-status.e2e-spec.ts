// Scenarios: specs/videos-upload-status.plan.md
import type { UploadProgressDto } from '../src/videos/dto/upload-progress.dto';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  bodyOf,
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const PART_SIZE = 64 * 1024 ** 2;

describe('videos-upload-status', () => {
  let context: VideosE2eContext;
  let owner: TestMember;
  let slug: string;

  beforeAll(async () => {
    context = await VideosE2eContext.create();
  });

  beforeEach(async () => {
    await context.clean();
    owner = await context.createMember('owner');
    slug = await context.startUpload(owner, PART_SIZE + 10);
  });

  afterAll(async () => {
    await context.close();
  });

  const getUpload = (target: string, member = owner) =>
    context.http
      .get(`/videos/${target}/upload`)
      .set('Authorization', member.authorization);

  // 1. Andamento do upload
  it('lista-partes-enviadas: should list only the parts already sent', async () => {
    await context.sendPart(slug, 1, Buffer.alloc(PART_SIZE));

    const response = await getUpload(slug).expect(200);

    expect(bodyOf<UploadProgressDto>(response)).toEqual({
      part_size_bytes: PART_SIZE,
      part_count: 2,
      uploaded_parts: [{ part_number: 1, size_bytes: PART_SIZE }],
      upload_expires_at: expect.any(String) as string,
    });
  });

  it('lista-vazia-antes-do-envio: should list no parts right after the start', async () => {
    const response = await getUpload(slug).expect(200);

    expect(bodyOf<UploadProgressDto>(response).uploaded_parts).toEqual([]);
  });

  // 2. Erros
  it('recusa-outro-canal: should refuse a user of another channel', async () => {
    const other = await context.createMember('other');

    const response = await getUpload(slug, other).expect(403);

    expect(response.body).toMatchObject({ error: 'NOT_VIDEO_OWNER' });
  });

  it.each(['aaaaaaaaaaa', 'malformed', 'aaaaaaaaaa%00'])(
    'slug-inexistente: should answer 404 for %s',
    async (unknown) => {
      const response = await getUpload(unknown).expect(404);

      expect(response.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
    },
  );

  it('upload-ja-concluido: should refuse a video that is processing', async () => {
    await context.videoRepository.update(
      { slug },
      { status: VideoStatus.PROCESSING },
    );

    const response = await getUpload(slug).expect(409);

    expect(response.body).toMatchObject({ error: 'UPLOAD_ALREADY_COMPLETED' });
  });

  it('prazo-vencido: should refuse an upload older than 7 days', async () => {
    await context.expireUpload(slug);

    const response = await getUpload(slug).expect(410);

    expect(response.body).toMatchObject({ error: 'UPLOAD_EXPIRED' });
  });

  it('exige-token: should refuse an anonymous request', async () => {
    await context.http.get(`/videos/${slug}/upload`).expect(401);
  });
});
