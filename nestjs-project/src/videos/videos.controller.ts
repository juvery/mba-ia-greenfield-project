import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Redirect,
  type HttpRedirectResponse,
} from '@nestjs/common';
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
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { CreateVideoDto } from './dto/create-video.dto';
import { StartedUploadDto } from './dto/started-upload.dto';
import { UploadProgressDto } from './dto/upload-progress.dto';
import { CreatePartUrlsDto } from './dto/create-part-urls.dto';
import { PartUrlsDto } from './dto/part-urls.dto';
import { VideoStatusDto } from './dto/video-status.dto';
import { VideoDetailsDto } from './dto/video-details.dto';
import { VideoPlaybackService } from './video-playback.service';
import { VideoSlugPipe } from './video-slug.pipe';
import { VideoUploadsService } from './video-uploads.service';

// Uploading and seeking make many requests; the global limit is meant for auth
@SkipThrottle()
@ApiTags('videos')
@Controller('videos')
export class VideosController {
  constructor(
    private readonly videoUploadsService: VideoUploadsService,
    private readonly videoPlaybackService: VideoPlaybackService,
  ) {}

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

  @Post(':slug/upload/part-urls')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get addresses to send parts of the file',
    description:
      'Signs one address per requested part, valid for 1 hour. Each part is sent with a `PUT` straight to the storage and must have exactly the informed size. Addresses can be requested again without losing the parts already sent.',
  })
  @ApiResponse({
    status: 200,
    description: 'Signed addresses',
    type: PartUrlsDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid list, or part beyond the end of the file',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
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
  async createPartUrls(
    @CurrentUser() user: JwtPayload,
    @Param('slug', VideoSlugPipe) slug: string,
    @Body() dto: CreatePartUrlsDto,
  ): Promise<PartUrlsDto> {
    return this.videoUploadsService.signParts(user.sub, slug, dto.part_numbers);
  }

  @Post(':slug/upload/complete')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Complete an upload',
    description:
      'Checks the parts, assembles the file and requests its processing in the background. Can be repeated while the video is processing.',
  })
  @ApiResponse({
    status: 202,
    description: 'File assembled and processing requested',
    type: VideoStatusDto,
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
    description: 'Parts missing, or video already processed',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 410,
    description: 'Upload expired',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async completeUpload(
    @CurrentUser() user: JwtPayload,
    @Param('slug', VideoSlugPipe) slug: string,
  ): Promise<VideoStatusDto> {
    return this.videoUploadsService.complete(user.sub, slug);
  }

  @Public()
  @Get(':slug')
  @ApiOperation({
    summary: 'Get a video',
    description:
      'Public address of the video. Title and status are shown in any status, which also serves to follow the processing; the other fields are `null` until the video is ready.',
  })
  @ApiResponse({
    status: 200,
    description: 'Video found',
    type: VideoDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async findOne(
    @Param('slug', VideoSlugPipe) slug: string,
  ): Promise<VideoDetailsDto> {
    return this.videoPlaybackService.getDetails(slug);
  }

  @Public()
  @Get(':slug/stream')
  @Header('Cache-Control', 'no-store')
  @Redirect()
  @ApiOperation({
    summary: 'Stream a video',
    description:
      'Redirects to a temporary address in the storage, which answers `Range` requests. Can be used directly as the source of a video player.',
  })
  @ApiResponse({
    status: 302,
    description: 'Redirect to the file in the storage, valid for 6 hours',
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is not ready',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async stream(
    @Param('slug', VideoSlugPipe) slug: string,
  ): Promise<HttpRedirectResponse> {
    const url = await this.videoPlaybackService.getStreamUrl(slug);
    return { url, statusCode: HttpStatus.FOUND };
  }

  @Public()
  @Get(':slug/download')
  @Header('Cache-Control', 'no-store')
  @Redirect()
  @ApiOperation({
    summary: 'Download a video',
    description:
      'Redirects to a temporary address in the storage, which answers with the original file as an attachment.',
  })
  @ApiResponse({
    status: 302,
    description: 'Redirect to the file in the storage, valid for 6 hours',
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is not ready',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async download(
    @Param('slug', VideoSlugPipe) slug: string,
  ): Promise<HttpRedirectResponse> {
    const url = await this.videoPlaybackService.getDownloadUrl(slug);
    return { url, statusCode: HttpStatus.FOUND };
  }
}
