import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
} from 'class-validator';
import { MAX_UPLOAD_PARTS } from '../videos.constants';

export class CreatePartUrlsDto {
  /** Numbers of the parts to send, starting at 1, without repetition. */
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_UPLOAD_PARTS)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_UPLOAD_PARTS, { each: true })
  part_numbers: number[];
}
