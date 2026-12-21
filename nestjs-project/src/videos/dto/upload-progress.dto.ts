import { ApiProperty } from '@nestjs/swagger';
import { MAX_UPLOAD_PARTS, UPLOAD_PART_SIZE_BYTES } from '../videos.constants';

export class UploadedPartDto {
  @ApiProperty({ minimum: 1, maximum: MAX_UPLOAD_PARTS, example: 1 })
  part_number: number;

  @ApiProperty({ example: UPLOAD_PART_SIZE_BYTES })
  size_bytes: number;
}

export class UploadProgressDto {
  @ApiProperty({
    description: 'Size of every part, except the last one.',
    example: UPLOAD_PART_SIZE_BYTES,
  })
  part_size_bytes: number;

  @ApiProperty({ minimum: 1, maximum: MAX_UPLOAD_PARTS, example: 2 })
  part_count: number;

  @ApiProperty({
    description: 'Parts already received by the storage.',
    type: [UploadedPartDto],
  })
  uploaded_parts: UploadedPartDto[];

  @ApiProperty({
    description: 'The upload can be resumed until this moment.',
    type: String,
    format: 'date-time',
  })
  upload_expires_at: Date;
}
