import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { CreateVideoDto } from './dto/create-video.dto';
import { StartedUploadDto } from './dto/started-upload.dto';
import { UploadProgressDto } from './dto/upload-progress.dto';
import { VideoSlugPipe } from './video-slug.pipe';
import { VideoUploadsService } from './video-uploads.service';

// Uploading and seeking make many requests; the global limit is meant for auth
@SkipThrottle()
@ApiTags('videos')
@Controller('videos')
export class VideosController {
  constructor(private readonly videoUploadsService: VideoUploadsService) {}

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Start a video upload',
    description:
      'Registers the video as a draft in the channel of the user and opens a multipart upload. The file itself is sent in parts straight to the storage, using the addresses of `POST /videos/{slug}/upload/part-urls`.',
  })
  @ApiResponse({
    status: 201,
    description: 'Draft created and upload opened',
    type: StartedUploadDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid body, media type not accepted or file above 10 GiB',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid token' })
  async create(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateVideoDto,
  ): Promise<StartedUploadDto> {
    return this.videoUploadsService.start(user.sub, dto);
  }

  @Get(':slug/upload')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get the progress of an upload',
    description:
      'Lists the parts already received by the storage, so an interrupted upload can be resumed by sending only the missing ones.',
  })
  @ApiResponse({
    status: 200,
    description: 'Progress of the upload',
    type: UploadProgressDto,
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid token' })
  @ApiResponse({
    status: 403,
    description: 'Video belongs to another channel',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Upload already completed',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 410,
    description: 'Upload expired',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async getUpload(
    @CurrentUser() user: JwtPayload,
    @Param('slug', VideoSlugPipe) slug: string,
  ): Promise<UploadProgressDto> {
    return this.videoUploadsService.getProgress(user.sub, slug);
  }
}
