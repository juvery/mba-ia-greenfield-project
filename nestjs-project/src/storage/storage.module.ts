import { Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import storageConfig from '../config/storage.config';
import {
  S3_INTERNAL_CLIENT,
  S3_PUBLIC_SIGNING_CLIENT,
} from './storage.constants';
import { StorageService } from './storage.service';

/**
 * Without it, a stopped storage holds each of the 3 attempts of the SDK for
 * several seconds. There is no limit for the response: assembling a 10 GiB file
 * may take long.
 */
const CONNECTION_TIMEOUT_MS = 1_500;

function createClient(
  config: ConfigType<typeof storageConfig>,
  endpoint: string,
): S3Client {
  return new S3Client({
    endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
    requestHandler: { connectionTimeout: CONNECTION_TIMEOUT_MS },
    // The default would sign the checksum of an empty body into part URLs
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
}

@Module({
  providers: [
    {
      provide: S3_INTERNAL_CLIENT,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>) =>
        createClient(config, config.endpoint),
    },
    {
      // The host is part of the signature, so URLs handed to clients need a
      // client configured with the endpoint they will use
      provide: S3_PUBLIC_SIGNING_CLIENT,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>) =>
        createClient(config, config.publicEndpoint),
    },
    StorageService,
  ],
  exports: [StorageService],
})
export class StorageModule {}
