import { ApiProperty } from '@nestjs/swagger';
import type { VideoMetadata } from '../entities/video.entity';
import { VideoStatusDto } from './video-status.dto';

export class VideoMetadataDto implements VideoMetadata {
  @ApiProperty({ example: 'mov,mp4,m4a,3gp,3g2,mj2' })
  container: string;

  @ApiProperty({ example: 1920 })
  width: number;

  @ApiProperty({ example: 1080 })
  height: number;

  @ApiProperty({ example: 'h264' })
  video_codec: string;

  @ApiProperty({ type: String, nullable: true, example: 'aac' })
  audio_codec: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 29.97 })
  frame_rate: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 4_500_000 })
  bit_rate: number | null;
}

/** Everything besides the status is `null` until the video is ready. */
export class VideoDetailsDto extends VideoStatusDto {
  @ApiProperty({ type: Number, nullable: true, example: 63.5 })
  duration_seconds: number | null;

  @ApiProperty({ type: VideoMetadataDto, nullable: true })
  metadata: VideoMetadataDto | null;

  @ApiProperty({
    description: 'Temporary address of the thumbnail image.',
    type: String,
    format: 'uri',
    nullable: true,
  })
  thumbnail_url: string | null;
}
