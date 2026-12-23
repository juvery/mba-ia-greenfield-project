import { randomUUID } from 'node:crypto';
import { parse } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { isUniqueViolationOnColumn } from '../common/database/unique-violation.util';
import {
  InvalidPartNumberException,
  NotVideoOwnerException,
  UploadAlreadyCompletedException,
  UploadExpiredException,
  UploadIncompleteException,
  VideoNotFoundException,
} from '../common/exceptions/domain.exception';
import { MultipartUploadNotFoundError } from '../storage/storage.errors';
import { StorageService } from '../storage/storage.service';
import type { UploadedPart } from '../storage/storage.types';
import type { PartUrlsDto } from './dto/part-urls.dto';
import type { StartedUploadDto } from './dto/started-upload.dto';
import type { UploadProgressDto } from './dto/upload-progress.dto';
import type { VideoStatusDto } from './dto/video-status.dto';
import { Video, VideoStatus } from './entities/video.entity';
import { countParts, partSize } from './upload-parts.util';
import { VideoProcessingQueue } from './video-processing.queue';
import { generateVideoSlug } from './video-slug';
import {
  type AcceptedContentType,
  PART_URL_EXPIRY_SECONDS,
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
    private readonly videoProcessingQueue: VideoProcessingQueue,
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

  /** What the storage already has, so the client can send only the rest. */
  async getProgress(userId: string, slug: string): Promise<UploadProgressDto> {
    const video = await this.findOwnDraft(userId, slug);
    const parts = await this.listUploadedParts(video);

    return {
      part_size_bytes: UPLOAD_PART_SIZE_BYTES,
      part_count: countParts(video.size_bytes),
      uploaded_parts: parts.map(({ partNumber, sizeBytes }) => ({
        part_number: partNumber,
        size_bytes: sizeBytes,
      })),
      upload_expires_at: uploadExpiresAt(video),
    };
  }

  /** Signs the addresses that receive the given parts, straight in the storage. */
  async signParts(
    userId: string,
    slug: string,
    partNumbers: number[],
  ): Promise<PartUrlsDto> {
    const video = await this.findOwnDraft(userId, slug);
    const partCount = countParts(video.size_bytes);
    if (partNumbers.some((number) => number < 1 || number > partCount)) {
      throw new InvalidPartNumberException(partCount);
    }
    // Refuses to sign parts of an upload the storage has already discarded
    await this.listUploadedParts(video);

    const urlsExpireAt = new Date(Date.now() + PART_URL_EXPIRY_SECONDS * 1000);
    const parts = await Promise.all(
      partNumbers.map(async (partNumber) => {
        const sizeBytes = partSize(partNumber, video.size_bytes);
        const url = await this.storageService.signPartUrl({
          key: video.video_key,
          uploadId: video.upload_id,
          partNumber,
          sizeBytes,
          expiresInSeconds: PART_URL_EXPIRY_SECONDS,
        });
        return { part_number: partNumber, url, size_bytes: sizeBytes };
      }),
    );
    return { parts, urls_expire_at: urlsExpireAt };
  }

  /**
   * Assembles the file and asks for its processing. Can be repeated: a crash
   * between the storage, the database and the queue is recovered by calling it
   * again.
   */
  async complete(userId: string, slug: string): Promise<VideoStatusDto> {
    const video = await this.findOwnVideo(userId, slug);
    if (video.status !== VideoStatus.PROCESSING) {
      assertAcceptsUpload(video);
      await this.assembleFile(video);
      // Conditional: a concurrent call may already have moved it forward
      await this.videoRepository.update(
        { id: video.id, status: VideoStatus.DRAFT },
        { status: VideoStatus.PROCESSING },
      );
    }
    await this.videoProcessingQueue.enqueue(video.id);

    return {
      slug: video.slug,
      title: video.title,
      status: VideoStatus.PROCESSING,
    };
  }

  private async assembleFile(video: Video): Promise<void> {
    const { video_key: key, upload_id: uploadId, size_bytes: size } = video;
    try {
      const parts = await this.storageService.listParts(key, uploadId);
      if (!isCompleteSet(parts, size)) throw new UploadIncompleteException();
      await this.storageService.completeMultipartUpload(key, uploadId, parts);
    } catch (error) {
      if (!(error instanceof MultipartUploadNotFoundError)) throw error;
      // Either the storage discarded it, or an earlier call already assembled
      // the file; the size check below tells them apart
    }

    if ((await this.storageService.getObjectSize(key)) !== size) {
      throw new UploadExpiredException();
    }
  }

  private async findOwnVideo(userId: string, slug: string): Promise<Video> {
    const video = await this.videoRepository.findOne({
      where: { slug },
      relations: { channel: true },
      select: {
        id: true,
        slug: true,
        title: true,
        status: true,
        size_bytes: true,
        video_key: true,
        upload_id: true,
        created_at: true,
        channel: { id: true, user_id: true },
      },
    });
    if (!video) throw new VideoNotFoundException();
    if (video.channel.user_id !== userId) throw new NotVideoOwnerException();
    return video;
  }

  private async findOwnDraft(userId: string, slug: string): Promise<Video> {
    const video = await this.findOwnVideo(userId, slug);
    assertAcceptsUpload(video);
    return video;
  }

  private async listUploadedParts(video: Video): Promise<UploadedPart[]> {
    try {
      return await this.storageService.listParts(
        video.video_key,
        video.upload_id,
      );
    } catch (error) {
      if (error instanceof MultipartUploadNotFoundError) {
        throw new UploadExpiredException();
      }
      throw error;
    }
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
  return parse(filename).name.trim() || filename.trim();
}

function isCompleteSet(parts: UploadedPart[], sizeBytes: number): boolean {
  return (
    parts.length === countParts(sizeBytes) &&
    parts.every(
      (part, index) =>
        part.partNumber === index + 1 &&
        part.sizeBytes === partSize(part.partNumber, sizeBytes),
    )
  );
}

function assertAcceptsUpload(video: Video): void {
  if (video.status !== VideoStatus.DRAFT) {
    throw new UploadAlreadyCompletedException();
  }
  // The storage only cleans up from time to time, so the deadline is kept here
  if (uploadExpiresAt(video).getTime() <= Date.now()) {
    throw new UploadExpiredException();
  }
}

function uploadExpiresAt(video: Pick<Video, 'created_at'>): Date {
  return new Date(video.created_at.getTime() + UPLOAD_LIFETIME_MS);
}
