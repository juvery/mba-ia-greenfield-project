import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  VideoNotFoundException,
  VideoNotReadyException,
} from '../common/exceptions/domain.exception';
import { StorageService } from '../storage/storage.service';
import type { VideoDetailsDto } from './dto/video-details.dto';
import { Video, VideoStatus } from './entities/video.entity';
import { PLAYBACK_URL_EXPIRY_SECONDS } from './videos.constants';

/** What anyone with the link of a video can see and do. */
@Injectable()
export class VideoPlaybackService {
  constructor(
    @InjectRepository(Video)
    private readonly videoRepository: Repository<Video>,
    private readonly storageService: StorageService,
  ) {}

  /** Title and status in any status; the rest only when the video is ready. */
  async getDetails(slug: string): Promise<VideoDetailsDto> {
    const video = await this.findBySlug(slug);
    const isReady = video.status === VideoStatus.READY;

    return {
      slug: video.slug,
      title: video.title,
      status: video.status,
      duration_seconds: isReady ? video.duration_seconds : null,
      metadata: isReady ? video.metadata : null,
      thumbnail_url:
        isReady && video.thumbnail_key
          ? await this.storageService.signPublicReadUrl({
              key: video.thumbnail_key,
              expiresInSeconds: PLAYBACK_URL_EXPIRY_SECONDS,
            })
          : null,
    };
  }

  /** The storage answers `Range` requests on this address. */
  async getStreamUrl(slug: string): Promise<string> {
    const video = await this.findReady(slug);
    return this.storageService.signPublicReadUrl({
      key: video.video_key,
      expiresInSeconds: PLAYBACK_URL_EXPIRY_SECONDS,
    });
  }

  async getDownloadUrl(slug: string): Promise<string> {
    const video = await this.findReady(slug);
    return this.storageService.signPublicReadUrl({
      key: video.video_key,
      expiresInSeconds: PLAYBACK_URL_EXPIRY_SECONDS,
      downloadFilename: video.original_filename,
    });
  }

  private async findReady(slug: string): Promise<Video> {
    const video = await this.findBySlug(slug);
    if (video.status !== VideoStatus.READY) throw new VideoNotReadyException();
    return video;
  }

  private async findBySlug(slug: string): Promise<Video> {
    const video = await this.videoRepository.findOneBy({ slug });
    if (!video) throw new VideoNotFoundException();
    return video;
  }
}
