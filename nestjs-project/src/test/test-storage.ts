import {
  AbortMultipartUploadCommand,
  DeleteObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import storageConfig from '../config/storage.config';

const TEST_BUCKET = 'streamtube-test';

function createTestClient(): S3Client {
  const config = storageConfig();
  if (config.bucket !== TEST_BUCKET) {
    throw new Error(`Refusing to touch bucket "${config.bucket}" in tests`);
  }
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
  });
}

export async function listOpenUploads(prefix = ''): Promise<string[]> {
  const client = createTestClient();
  const { Uploads } = await client.send(
    new ListMultipartUploadsCommand({ Bucket: TEST_BUCKET, Prefix: prefix }),
  );
  client.destroy();
  return (Uploads ?? []).map((upload) => upload.Key ?? '');
}

/** Deletes every object and unfinished upload of the test bucket. */
export async function cleanTestStorage(): Promise<void> {
  const client = createTestClient();
  const { Contents } = await client.send(
    new ListObjectsV2Command({ Bucket: TEST_BUCKET }),
  );
  for (const { Key } of Contents ?? []) {
    await client.send(new DeleteObjectCommand({ Bucket: TEST_BUCKET, Key }));
  }
  const { Uploads } = await client.send(
    new ListMultipartUploadsCommand({ Bucket: TEST_BUCKET }),
  );
  for (const { Key, UploadId } of Uploads ?? []) {
    await client.send(
      new AbortMultipartUploadCommand({ Bucket: TEST_BUCKET, Key, UploadId }),
    );
  }
  client.destroy();
}
