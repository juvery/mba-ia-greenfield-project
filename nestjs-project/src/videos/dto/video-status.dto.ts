import { ApiProperty } from '@nestjs/swagger';
import { VideoStatus } from '../entities/video.entity';

export class VideoStatusDto {
  @ApiProperty({
    description: 'Unique public identifier of the video, used in its URL.',
    example: 'dQw4w9WgXcQ',
  })
  slug: string;

  @ApiProperty({ example: 'My first video' })
  title: string;

  @ApiProperty({ enum: VideoStatus, example: VideoStatus.PROCESSING })
  status: VideoStatus;
}
