import { ApiProperty } from '@nestjs/swagger';
import { MAX_UPLOAD_PARTS, UPLOAD_PART_SIZE_BYTES } from '../videos.constants';

export class PartUrlDto {
  @ApiProperty({ minimum: 1, maximum: MAX_UPLOAD_PARTS, example: 1 })
  part_number: number;

  @ApiProperty({
    description: 'Send the part with a PUT to this address.',
    format: 'uri',
  })
  url: string;

  @ApiProperty({
    description: 'Exact number of bytes the storage accepts for this part.',
    example: UPLOAD_PART_SIZE_BYTES,
  })
  size_bytes: number;
}

export class PartUrlsDto {
  @ApiProperty({ type: [PartUrlDto] })
  parts: PartUrlDto[];

  @ApiProperty({
    description: 'After this moment, ask for new addresses.',
    type: String,
    format: 'date-time',
  })
  urls_expire_at: Date;
}
