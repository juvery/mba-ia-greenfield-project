// Runs before each test file, after dotenv/config.
// Separate bucket and queue prefix: tests never touch development objects, and
// a running video-worker never picks up jobs created by tests.
process.env.S3_BUCKET = 'streamtube-test';
process.env.QUEUE_PREFIX = 'streamtube-test';
// Tests run inside the container, where the public endpoint is unreachable.
process.env.S3_PUBLIC_ENDPOINT =
  process.env.S3_ENDPOINT || 'http://storage:9000';
