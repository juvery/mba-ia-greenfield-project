// Scenarios: specs/videos-create.plan.md
import type { StartedUploadDto } from '../src/videos/dto/started-upload.dto';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  bodyOf,
  type TestMember,
  VideosE2eContext,
} from './support/videos-e2e-context';

const PART_SIZE = 64 * 1024 ** 2;
const TEN_GIB = 10 * 1024 ** 3;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const validBody = {
  filename: 'aula 01.mp4',
  content_type: 'video/mp4',
  size_bytes: PART_SIZE + 1,
};

describe('videos-create', () => {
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

  const create = (body: object) =>
    context.http
      .post('/videos')
      .set('Authorization', owner.authorization)
      .send(body);

  // 1. Início do upload
  it('cria-rascunho: should register the draft before any byte is sent', async () => {
    const response = await create({ ...validBody, title: 'Aula' }).expect(201);

    const upload = bodyOf<StartedUploadDto>(response);
    const [video] = await context.videoRepository.find();
    expect(upload).toEqual({
      slug: expect.stringMatching(/^[A-Za-z0-9_-]{11}$/) as string,
      title: 'Aula',
      status: 'draft',
      part_size_bytes: PART_SIZE,
      part_count: 2,
      upload_expires_at: new Date(
        video.created_at.getTime() + SEVEN_DAYS_MS,
      ).toISOString(),
    });
    expect(video).toMatchObject({
      slug: upload.slug,
      status: VideoStatus.DRAFT,
      channel_id: owner.channel.id,
    });
  });

  it('usa-nome-do-arquivo-como-titulo: should default the title to the file name', async () => {
    const response = await create(validBody).expect(201);

    expect(bodyOf<StartedUploadDto>(response).title).toBe('aula 01');
  });

  it('aceita-o-limite-de-10-gib: should accept a file of exactly 10 GiB', async () => {
    const response = await create({
      ...validBody,
      size_bytes: TEN_GIB,
    }).expect(201);

    expect(bodyOf<StartedUploadDto>(response).part_count).toBe(160);
  });

  it('nao-aplica-o-limite-global: should not limit the number of requests', async () => {
    for (let call = 0; call < 11; call++) {
      await create(validBody).expect(201);
    }
  });

  it.each([
    [' .mp4', '.mp4'],
    [' aula 01 .mp4', 'aula 01'],
  ])(
    'nunca-grava-titulo-em-branco: should turn the file name "%s" into the title "%s"',
    async (filename, title) => {
      const response = await create({ ...validBody, filename }).expect(201);

      expect(bodyOf<StartedUploadDto>(response).title).toBe(title);
      await expect(context.videoRepository.find()).resolves.toMatchObject([
        { title, original_filename: filename },
      ]);
    },
  );

  // 2. Validação
  it('recusa-acima-do-limite: should refuse a file above 10 GiB', async () => {
    const response = await create({
      ...validBody,
      size_bytes: TEN_GIB + 1,
    }).expect(400);

    expect(response.body).toMatchObject({ error: 'VALIDATION_ERROR' });
    await expect(context.videoRepository.count()).resolves.toBe(0);
  });

  it('recusa-tipo-nao-aceito: should refuse other media types', async () => {
    const response = await create({
      ...validBody,
      content_type: 'video/x-matroska',
    }).expect(400);

    expect(response.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  it.each([
    ['without filename', { ...validBody, filename: undefined }],
    ['with a blank filename', { ...validBody, filename: '   ' }],
    ['with size_bytes 0', { ...validBody, size_bytes: 0 }],
    ['with a blank title', { ...validBody, title: '  ' }],
    ['with a NUL in filename', { ...validBody, filename: 'a\u0000.mp4' }],
    ['with an unknown field', { ...validBody, slug: 'abcdefghijk' }],
  ])('recusa-corpo-invalido: should refuse a body %s', async (_case, body) => {
    const response = await create(body).expect(400);

    expect(response.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  // 3. Autorização
  it('exige-token: should refuse an anonymous request', async () => {
    await context.http.post('/videos').send(validBody).expect(401);

    await expect(context.videoRepository.count()).resolves.toBe(0);
  });
});
