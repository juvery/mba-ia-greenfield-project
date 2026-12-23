import { randomUUID } from 'node:crypto';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { cleanTestStorage } from '../test/test-storage';
import { MultipartUploadNotFoundError } from './storage.errors';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';

const MIN_PART_SIZE = 5 * 1024 * 1024;
const TEXT = 'text/plain';

async function createStorageModule(
  overrides: Partial<ReturnType<typeof storageConfig>> = {},
): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
      StorageModule,
    ],
  })
    .overrideProvider(storageConfig.KEY)
    .useValue({ ...storageConfig(), ...overrides })
    .compile();
}

describe('StorageService (integration)', () => {
  let module: TestingModule;
  let storage: StorageService;
  let key: string;

  beforeAll(async () => {
    module = await createStorageModule();
    storage = module.get(StorageService);
  });

  beforeEach(() => {
    key = `tests/${randomUUID()}`;
  });

  afterAll(async () => {
    await cleanTestStorage();
    await module.close();
  });

  async function uploadPart(
    uploadId: string,
    partNumber: number,
    body: Buffer,
    signedSize = body.length,
  ): Promise<Response> {
    const url = await storage.signPartUrl({
      key,
      uploadId,
      partNumber,
      sizeBytes: signedSize,
      expiresInSeconds: 60,
    });
    return fetch(url, { method: 'PUT', body: new Uint8Array(body) });
  }

  // 192.0.2.0/24 is reserved for documentation, so nothing answers there
  it('should fail within 6 seconds when the storage does not answer', async () => {
    const offline = await createStorageModule({
      endpoint: 'http://192.0.2.1:9000',
    });
    const startedAt = Date.now();

    await expect(
      offline.get(StorageService).createMultipartUpload(key, 'video/mp4'),
    ).rejects.toThrow();

    expect(Date.now() - startedAt).toBeLessThan(6_000);
    await offline.close();
  }, 60_000);

  describe('multipart upload', () => {
    it('should store an object sent in two parts through signed URLs', async () => {
      const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
      const first = await uploadPart(uploadId, 1, Buffer.alloc(MIN_PART_SIZE));
      const second = await uploadPart(uploadId, 2, Buffer.alloc(100, 1));
      const parts = await storage.listParts(key, uploadId);

      await storage.completeMultipartUpload(key, uploadId, parts);

      expect([first.status, second.status]).toEqual([200, 200]);
      expect(parts.map((p) => [p.partNumber, p.sizeBytes])).toEqual([
        [1, MIN_PART_SIZE],
        [2, 100],
      ]);
      await expect(storage.getObjectSize(key)).resolves.toBe(
        MIN_PART_SIZE + 100,
      );
    });

    it('should refuse a part whose size differs from the signed one', async () => {
      const uploadId = await storage.createMultipartUpload(key, 'video/mp4');

      const response = await uploadPart(uploadId, 1, Buffer.alloc(101), 100);

      expect(response.status).toBe(403);
      await expect(storage.listParts(key, uploadId)).resolves.toEqual([]);
    });

    it('should report an upload that no longer exists', async () => {
      const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
      await storage.abortMultipartUpload(key, uploadId);

      await expect(storage.listParts(key, uploadId)).rejects.toThrow(
        MultipartUploadNotFoundError,
      );
      await expect(
        storage.completeMultipartUpload(key, uploadId, [
          { partNumber: 1, sizeBytes: 1, etag: '"0"' },
        ]),
      ).rejects.toThrow(MultipartUploadNotFoundError);
    });
  });

  describe('objects', () => {
    it('should return null as the size of a missing object', async () => {
      await expect(storage.getObjectSize(key)).resolves.toBeNull();
    });

    it('should serve only the requested range', async () => {
      const body = Buffer.from('0123456789'.repeat(100));
      await storage.putObject(key, body, TEXT);
      const url = await storage.signPublicReadUrl({
        key,
        expiresInSeconds: 60,
      });

      const response = await fetch(url, { headers: { Range: 'bytes=0-99' } });

      expect(response.status).toBe(206);
      expect(response.headers.get('content-range')).toBe('bytes 0-99/1000');
      expect(response.headers.get('content-disposition')).toBeNull();
      expect(Buffer.from(await response.arrayBuffer())).toEqual(
        body.subarray(0, 100),
      );
    });

    it('should serve a download with the original file name', async () => {
      await storage.putObject(key, Buffer.from('x'), TEXT);
      const url = await storage.signPublicReadUrl({
        key,
        expiresInSeconds: 60,
        downloadFilename: 'aula "1" de introdução.mp4',
      });

      const response = await fetch(url);

      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="aula _1_ de introdu__o.mp4"; filename*=UTF-8''aula%20%221%22%20de%20introdu%C3%A7%C3%A3o.mp4`,
      );
    });

    it('should refuse an unsigned read', async () => {
      await storage.putObject(key, Buffer.from('x'), TEXT);
      const url = new URL(await storage.signInternalReadUrl(key, 60));
      url.search = '';

      const response = await fetch(url);

      expect(response.status).toBe(403);
    });
  });

  it('should sign client URLs with the public endpoint and worker URLs with the internal one', async () => {
    const separated = await createStorageModule({
      endpoint: 'http://internal.test:9000',
      publicEndpoint: 'https://cdn.test',
    });
    const service = separated.get(StorageService);

    const part = await service.signPartUrl({
      key,
      uploadId: 'id',
      partNumber: 1,
      sizeBytes: 1,
      expiresInSeconds: 60,
    });
    const read = await service.signPublicReadUrl({ key, expiresInSeconds: 60 });
    const internal = await service.signInternalReadUrl(key, 60);

    expect(new URL(part).origin).toBe('https://cdn.test');
    expect(new URL(read).origin).toBe('https://cdn.test');
    expect(new URL(internal).origin).toBe('http://internal.test:9000');
    await separated.close();
  });
});
