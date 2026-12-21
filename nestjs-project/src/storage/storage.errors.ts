/** The multipart upload was completed, aborted or discarded by the storage. */
export class MultipartUploadNotFoundError extends Error {
  constructor(key: string) {
    super(`Multipart upload not found for object "${key}"`);
    this.name = this.constructor.name;
  }
}
