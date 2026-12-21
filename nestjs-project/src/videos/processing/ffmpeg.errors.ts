/** The file itself cannot be processed; trying again would not help. */
export class InvalidMediaError extends Error {
  constructor(reason: string) {
    super(`Invalid media: ${reason}`);
    this.name = this.constructor.name;
  }
}
