// Scenarios: specs/videos-upload-part-urls.plan.md
import type { PartUrlsDto } from '../src/videos/dto/part-urls.dto';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  bodyOf,
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const PART_SIZE = 64 * 1024 ** 2;
const HOUR_MS = 60 * 60 * 1000;

describe('videos-upload-part-urls', () => {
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

  const requestUrls = (partNumbers: unknown, target = slug, member = owner) =>
    context.http
      .post(`/videos/${target}/upload/part-urls`)
      .set('Authorization', member.authorization)
      .send({ part_numbers: partNumbers });

  const put = (url: string, size: number) =>
    fetch(url, { method: 'PUT', body: new Uint8Array(size) });

  // 1. Assinatura das partes
  it('assina-e-aceita-o-envio: should sign an address that receives the part', async () => {
    const before = Date.now();

    const response = await requestUrls([2]).expect(200);

    const { parts, urls_expire_at } = bodyOf<PartUrlsDto>(response);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ part_number: 2, size_bytes: 10 });
    const validity = new Date(urls_expire_at).getTime() - before;
    expect(validity).toBeGreaterThanOrEqual(HOUR_MS);
    expect(validity).toBeLessThan(HOUR_MS + 10_000);

    const sent = await put(parts[0].url, 10);

    expect(sent.status).toBe(200);
    expect(sent.headers.get('etag')).toBeTruthy();
  });

  it('recusa-tamanho-diferente: should not accept a part of another size', async () => {
    const response = await requestUrls([2]).expect(200);

    const sent = await put(bodyOf<PartUrlsDto>(response).parts[0].url, 11);

    expect(sent.status).toBe(403);
  });

  // 2. Erros
  it.each([
    ['empty', []],
    ['repeated', [1, 1]],
    ['with 0', [0]],
    ['with 161', [161]],
    ['not a list', 'x'],
  ])(
    'recusa-lista-invalida: should refuse a list %s',
    async (_case, partNumbers) => {
      const response = await requestUrls(partNumbers).expect(400);

      expect(response.body).toMatchObject({ error: 'VALIDATION_ERROR' });
    },
  );

  it('recusa-parte-inexistente: should refuse a part beyond the end of the file', async () => {
    const response = await requestUrls([3]).expect(400);

    expect(response.body).toMatchObject({ error: 'INVALID_PART_NUMBER' });
  });

  it('recusa-outro-canal: should refuse a user of another channel', async () => {
    const other = await context.createMember('other');

    const response = await requestUrls([1], slug, other).expect(403);

    expect(response.body).toMatchObject({ error: 'NOT_VIDEO_OWNER' });
  });

  it('recusa-upload-indisponivel: should refuse unknown, processing and expired uploads', async () => {
    const processing = await context.startUpload(owner, 10);
    await context.videoRepository.update(
      { slug: processing },
      { status: VideoStatus.PROCESSING },
    );
    await context.expireUpload(slug);

    const unknown = await requestUrls([1], 'aaaaaaaaaaa').expect(404);
    const completed = await requestUrls([1], processing).expect(409);
    const expired = await requestUrls([1]).expect(410);

    expect(unknown.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
    expect(completed.body).toMatchObject({ error: 'UPLOAD_ALREADY_COMPLETED' });
    expect(expired.body).toMatchObject({ error: 'UPLOAD_EXPIRED' });
  });

  it('exige-token: should refuse an anonymous request', async () => {
    await context.http
      .post(`/videos/${slug}/upload/part-urls`)
      .send({ part_numbers: [1] })
      .expect(401);
  });
});
