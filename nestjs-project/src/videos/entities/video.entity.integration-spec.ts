import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { VerificationToken } from '../../auth/entities/verification-token.entity';
import { Channel } from '../../channels/entities/channel.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { User } from '../../users/entities/user.entity';
import { Video, VideoStatus } from './video.entity';

const ALL_ENTITIES = [User, Channel, Video, RefreshToken, VerificationToken];
const TEN_GIB = 10 * 1024 ** 3;

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let channel: Channel;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    videoRepository = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    const user = await dataSource
      .getRepository(User)
      .save({ email: 'video@example.com', password: 'hashed' });
    channel = await dataSource
      .getRepository(Channel)
      .save({ name: 'Channel', nickname: 'channel', user_id: user.id });
  });

  function buildVideo(overrides: Partial<Video> = {}): Video {
    const id = randomUUID();
    return videoRepository.create({
      id,
      slug: id.slice(0, 11),
      channel_id: channel.id,
      title: 'My video',
      original_filename: 'video.mp4',
      content_type: 'video/mp4',
      size_bytes: 1024,
      video_key: `videos/${id}/original`,
      upload_id: 'upload-id',
      ...overrides,
    });
  }

  it('should default to draft with the processing fields empty', async () => {
    const { id } = await videoRepository.save(buildVideo());

    const found = await videoRepository.findOneByOrFail({ id });

    expect(found.status).toBe(VideoStatus.DRAFT);
    expect(found.thumbnail_key).toBeNull();
    expect(found.duration_seconds).toBeNull();
    expect(found.metadata).toBeNull();
    expect(found.failure_reason).toBeNull();
    expect(found.created_at).toBeInstanceOf(Date);
  });

  it('should enforce unique slug constraint', async () => {
    await videoRepository.save(buildVideo({ slug: 'same-slug-1' }));

    await expect(
      videoRepository.save(buildVideo({ slug: 'same-slug-1' })),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('should reject a video of a channel that does not exist', async () => {
    await expect(
      videoRepository.save(buildVideo({ channel_id: randomUUID() })),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('should return size_bytes as a number, up to 10 GiB', async () => {
    const { id } = await videoRepository.save(
      buildVideo({ size_bytes: TEN_GIB }),
    );

    const found = await videoRepository.findOneByOrFail({ id });

    expect(found.size_bytes).toBe(TEN_GIB);
  });

  it('should exclude upload_id from the default selection', async () => {
    const { id } = await videoRepository.save(buildVideo());

    const found = await videoRepository.findOneByOrFail({ id });
    const withUpload = await videoRepository.findOneOrFail({
      where: { id },
      select: { id: true, upload_id: true },
    });

    expect(found.upload_id).toBeUndefined();
    expect(withUpload.upload_id).toBe('upload-id');
  });

  it('should load its channel, and the channel its videos', async () => {
    const { id } = await videoRepository.save(buildVideo());

    const video = await videoRepository.findOneOrFail({
      where: { id },
      relations: { channel: true },
    });
    const owner = await dataSource.getRepository(Channel).findOneOrFail({
      where: { id: channel.id },
      relations: { videos: true },
    });

    expect(video.channel.id).toBe(channel.id);
    expect(owner.videos.map((v) => v.id)).toEqual([id]);
  });
});
