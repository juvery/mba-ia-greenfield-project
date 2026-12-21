import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  // Lets the current job finish when the container is stopped
  app.enableShutdownHooks();
  Logger.log('Video worker is consuming the queue', 'Worker');
}
void bootstrap();
