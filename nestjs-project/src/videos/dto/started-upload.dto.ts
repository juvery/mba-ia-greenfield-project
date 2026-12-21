import { ApiProperty } from '@nestjs/swagger';
import { VideoStatus } from '../entities/video.entity';
import { MAX_UPLOAD_PARTS, UPLOAD_PART_SIZE_BYTES } from '../videos.constants';

export class StartedUploadDto {
  @ApiProperty({
    description: 'Unique public identifier of the video, used in its URL.',
    example: 'dQw4w9WgXcQ',
  })
  slug: string;

  @ApiProperty({ example: 'My first video' })
  title: string;

  @ApiProperty({ enum: VideoStatus, example: VideoStatus.DRAFT })
  status: VideoStatus;

  @ApiProperty({
    description: 'Size of every part, except the last one.',
    example: UPLOAD_PART_SIZE_BYTES,
  })
  part_size_bytes: number;

  @ApiProperty({ minimum: 1, maximum: MAX_UPLOAD_PARTS, example: 2 })
  part_count: number;

  @ApiProperty({
    description: 'The upload can be resumed until this moment.',
    type: String,
    format: 'date-time',
  })
  upload_expires_at: Date;
}
