import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StorageService } from '../../storage/storage.service';
import {
  Video,
  VideoFailureReason,
  VideoStatus,
} from '../entities/video.entity';
import { InvalidMediaError } from './ffmpeg.errors';
import { FfmpegService } from './ffmpeg.service';

// Longer than all FFmpeg time limits together
const READ_URL_EXPIRY_SECONDS = 15 * 60;

@Injectable()
export class VideoProcessingService {
  private readonly logger = new Logger(VideoProcessingService.name);

  constructor(
    @InjectRepository(Video)
    private readonly videoRepository: Repository<Video>,
    private readonly storageService: StorageService,
    private readonly ffmpegService: FfmpegService,
  ) {}

  /**
   * Fills in the metadata and the thumbnail and makes the video ready. The queue
   * may deliver a job more than once, so it only acts on a video in processing.
   */
  async process(videoId: string): Promise<void> {
    const video = await this.videoRepository.findOneBy({ id: videoId });
    if (video?.status !== VideoStatus.PROCESSING) {
      this.logger.warn(
        `Ignoring video ${videoId}: ${video ? `status is ${video.status}` : 'not found'}`,
      );
      return;
    }

    const url = await this.storageService.signInternalReadUrl(
      video.video_key,
      READ_URL_EXPIRY_SECONDS,
    );
    const { durationSeconds, metadata } = await this.ffmpegService.probe(url);
    if (!isSameFamily(metadata.container, video.content_type)) {
      throw new InvalidMediaError(
        `${metadata.container} declared as ${video.content_type}`,
      );
    }
    const thumbnail = await this.ffmpegService.extractThumbnail(
      url,
      durationSeconds,
    );
    const thumbnailKey = `videos/${video.id}/thumbnail.jpg`;
    await this.storageService.putObject(thumbnailKey, thumbnail, 'image/jpeg');

    await this.videoRepository.update(
      { id: video.id, status: VideoStatus.PROCESSING },
      {
        status: VideoStatus.READY,
        duration_seconds: durationSeconds,
        metadata,
        thumbnail_key: thumbnailKey,
      },
    );
  }

  async markAsFailed(
    videoId: string,
    reason: VideoFailureReason,
  ): Promise<void> {
    await this.videoRepository.update(
      { id: videoId, status: VideoStatus.PROCESSING },
      { status: VideoStatus.ERROR, failure_reason: reason },
    );
  }
}

/** ffprobe gives MP4 and MOV the same name, so they cannot be told apart. */
function isSameFamily(container: string, contentType: string): boolean {
  return container.includes('matroska') === (contentType === 'video/webm');
}
