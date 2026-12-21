import { Injectable, PipeTransform } from '@nestjs/common';
import { VideoNotFoundException } from '../common/exceptions/domain.exception';

const SLUG_FORMAT = /^[A-Za-z0-9_-]{11}$/;

/** A malformed identifier cannot belong to any video, so it never reaches SQL. */
@Injectable()
export class VideoSlugPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!SLUG_FORMAT.test(value)) throw new VideoNotFoundException();
    return value;
  }
}
