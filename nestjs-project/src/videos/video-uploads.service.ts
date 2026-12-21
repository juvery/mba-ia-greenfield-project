import { randomUUID } from 'node:crypto';
import { parse } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { isUniqueViolationOnColumn } from '../common/database/unique-violation.util';
import { StorageService } from '../storage/storage.service';
import type { StartedUploadDto } from './dto/started-upload.dto';
import { Video, VideoStatus } from './entities/video.entity';
import { countParts } from './upload-parts.util';
import { generateVideoSlug } from './video-slug';
import {
  type AcceptedContentType,
  UPLOAD_LIFETIME_MS,
  UPLOAD_PART_SIZE_BYTES,
} from './videos.constants';

const SLUG_COLUMN = 'slug';
const MAX_SLUG_ATTEMPTS = 5;

export interface StartUploadInput {
  filename: string;
  content_type: AcceptedContentType;
  size_bytes: number;
  title?: string;
}

@Injectable()
export class VideoUploadsService {
  private readonly logger = new Logger(VideoUploadsService.name);

  constructor(
    @InjectRepository(Video)
    private readonly videoRepository: Repository<Video>,
    private readonly channelsService: ChannelsService,
    private readonly storageService: StorageService,
  ) {}

  /** Registers the video as a draft and opens its upload in the storage. */
  async start(
    userId: string,
    input: StartUploadInput,
  ): Promise<StartedUploadDto> {
    const channel = await this.channelsService.findByUserId(userId);
    if (!channel) {
      // Registration always creates the channel together with the user
      throw new Error(`User ${userId} has no channel`);
    }

    const id = randomUUID();
    const videoKey = `videos/${id}/original`;
    const uploadId = await this.storageService.createMultipartUpload(
      videoKey,
      input.content_type,
    );

    let video: Video;
    try {
      video = await this.insertDraft({
        id,
        channel_id: channel.id,
        title: input.title ?? titleFromFilename(input.filename),
        status: VideoStatus.DRAFT,
        original_filename: input.filename,
        content_type: input.content_type,
        size_bytes: input.size_bytes,
        video_key: videoKey,
        upload_id: uploadId,
      });
    } catch (error) {
      await this.discardUpload(videoKey, uploadId);
      throw error;
    }

    return {
      slug: video.slug,
      title: video.title,
      status: video.status,
      part_size_bytes: UPLOAD_PART_SIZE_BYTES,
      part_count: countParts(video.size_bytes),
      upload_expires_at: uploadExpiresAt(video),
    };
  }

  private async insertDraft(draft: Partial<Video>): Promise<Video> {
    for (let attempt = 1; ; attempt++) {
      const video = this.videoRepository.create({
        ...draft,
        slug: generateVideoSlug(),
      });
      try {
        await this.videoRepository.insert(video);
        return video;
      } catch (error) {
        const canRetry =
          isUniqueViolationOnColumn(error, SLUG_COLUMN) &&
          attempt < MAX_SLUG_ATTEMPTS;
        if (!canRetry) throw error;
      }
    }
  }

  private async discardUpload(key: string, uploadId: string): Promise<void> {
    try {
      await this.storageService.abortMultipartUpload(key, uploadId);
    } catch (error) {
      // The storage discards it by itself later; the original failure, thrown
      // by the caller, is what matters
      this.logger.error(`Could not abort the upload of "${key}"`, error);
    }
  }
}

function titleFromFilename(filename: string): string {
  return parse(filename).name || filename;
}

function uploadExpiresAt(video: Pick<Video, 'created_at'>): Date {
  return new Date(video.created_at.getTime() + UPLOAD_LIFETIME_MS);
}
