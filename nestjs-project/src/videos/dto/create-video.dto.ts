import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ACCEPTED_CONTENT_TYPES,
  type AcceptedContentType,
  MAX_VIDEO_SIZE_BYTES,
} from '../videos.constants';

const NO_CONTROL_CHARACTERS = /^\P{Cc}*$/u;
const NOT_BLANK = /\S/;

export class CreateVideoDto {
  /** Original name of the file, used later as the download name. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(NOT_BLANK, { message: 'filename must not be blank' })
  @Matches(NO_CONTROL_CHARACTERS, {
    message: 'filename must not contain control characters',
  })
  filename: string;

  /** Media type of the file. */
  @IsIn(ACCEPTED_CONTENT_TYPES)
  content_type: AcceptedContentType;

  /** Exact size of the file in bytes, up to 10 GiB. */
  @IsInt()
  @Min(1)
  @Max(MAX_VIDEO_SIZE_BYTES)
  size_bytes: number;

  /** Title of the video. Defaults to the file name without its extension. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(NO_CONTROL_CHARACTERS, {
    message: 'title must not contain control characters',
  })
  title?: string;
}
