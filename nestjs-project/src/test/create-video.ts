import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Video } from '../videos/entities/video.entity';
import { generateVideoSlug } from '../videos/video-slug';

/** Saves a video straight in the database, without any upload. */
export async function createVideo(
  dataSource: DataSource,
  channelId: string,
  overrides: Partial<Video> = {},
): Promise<Video> {
  const id = randomUUID();
  return dataSource.getRepository(Video).save({
    id,
    slug: generateVideoSlug(),
    channel_id: channelId,
    title: 'Video',
    original_filename: 'video.mp4',
    content_type: 'video/mp4',
    size_bytes: 1,
    video_key: `videos/${id}/original`,
    upload_id: 'upload-id',
    ...overrides,
  });
}
