import { registerAs } from '@nestjs/config';

export default registerAs('storage', () => ({
  // Reached by the API and the worker, inside the Compose network
  endpoint: process.env.S3_ENDPOINT || 'http://storage:9000',
  // Reached by clients; used only to sign the URLs handed to them
  publicEndpoint: process.env.S3_PUBLIC_ENDPOINT || 'http://localhost:9000',
  region: process.env.S3_REGION || 'us-east-1',
  bucket: process.env.S3_BUCKET || 'streamtube',
  accessKey: process.env.S3_ACCESS_KEY || '',
  secretKey: process.env.S3_SECRET_KEY || '',
}));
