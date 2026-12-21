import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChannelsModule } from '../channels/channels.module';
import { StorageModule } from '../storage/storage.module';
import { Video } from './entities/video.entity';
import { VideoPlaybackService } from './video-playback.service';
import { VIDEO_PROCESSING_QUEUE } from './video-processing.constants';
import { VideoProcessingQueue } from './video-processing.queue';
import { VideoUploadsService } from './video-uploads.service';
import { VideosController } from './videos.controller';

/** API side of the videos domain. The queue consumer lives in WorkerModule. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Video]),
    BullModule.registerQueue({ name: VIDEO_PROCESSING_QUEUE }),
    ChannelsModule,
    StorageModule,
  ],
  controllers: [VideosController],
  providers: [VideoProcessingQueue, VideoUploadsService, VideoPlaybackService],
})
export class VideosModule {}
