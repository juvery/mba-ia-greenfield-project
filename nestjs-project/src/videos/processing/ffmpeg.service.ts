import { spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import type { VideoMetadata } from '../entities/video.entity';
import {
  INPUT_WHITELIST_ARGS,
  INVALID_MEDIA_CODES,
  MAX_OUTPUT_BYTES,
  PROBE_TIMEOUT_MS,
  THUMBNAIL_MAX_WIDTH,
  THUMBNAIL_POSITION_SECONDS,
  THUMBNAIL_TIMEOUT_MS,
  WEBM_VIDEO_CODECS,
} from './ffmpeg.constants';
import { InvalidMediaError } from './ffmpeg.errors';

export interface ProbeResult {
  durationSeconds: number;
  metadata: VideoMetadata;
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  disposition?: { attached_pic?: number };
  side_data_list?: { rotation?: number }[];
}

interface ProbeOutput {
  error?: { code: number; string: string };
  format?: { format_name?: string; duration?: string; bit_rate?: string };
  streams?: ProbeStream[];
}

interface CommandResult {
  exitCode: number | null;
  stdout: Buffer;
  stderr: string;
}

/** Runs ffprobe and ffmpeg over a URL, reading only the bytes they need. */
@Injectable()
export class FfmpegService {
  /** @throws InvalidMediaError when the file is not an accepted video. */
  async probe(url: string): Promise<ProbeResult> {
    const { exitCode, stdout, stderr } = await this.run(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_error',
        '-show_format',
        '-show_streams',
        '-of',
        'json',
        ...INPUT_WHITELIST_ARGS,
        url,
      ],
      url,
      PROBE_TIMEOUT_MS,
    );
    const output = parseOutput(stdout);

    if (exitCode !== 0 || output.error) {
      const isMediaFault =
        output.error !== undefined &&
        INVALID_MEDIA_CODES.includes(output.error.code) &&
        !hasNetworkFault(stderr);
      if (isMediaFault) throw new InvalidMediaError(output.error!.string);
      throw new Error(`ffprobe failed (exit code ${exitCode}): ${stderr}`);
    }
    return toProbeResult(output);
  }

  /** One frame from the beginning of the video, as JPEG. */
  async extractThumbnail(
    url: string,
    durationSeconds: number,
  ): Promise<Buffer> {
    const position = Math.min(THUMBNAIL_POSITION_SECONDS, durationSeconds / 2);
    const frame = await this.extractFrame(url, position);
    if (frame.length > 0) return frame;

    // The video track may end before the audio one
    const firstFrame = await this.extractFrame(url, 0);
    if (firstFrame.length > 0) return firstFrame;
    throw new InvalidMediaError('no frame could be decoded');
  }

  private async extractFrame(url: string, seconds: number): Promise<Buffer> {
    const { exitCode, stdout, stderr } = await this.run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        ...INPUT_WHITELIST_ARGS,
        '-ss',
        seconds.toFixed(3),
        '-i',
        url,
        // Capital V: ignores cover images
        '-map',
        '0:V:0',
        '-frames:v',
        '1',
        '-vf',
        `scale='min(${THUMBNAIL_MAX_WIDTH},iw)':-2`,
        '-c:v',
        'mjpeg',
        '-q:v',
        '3',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      url,
      THUMBNAIL_TIMEOUT_MS,
    );
    if (exitCode !== 0) {
      throw new Error(`ffmpeg failed (exit code ${exitCode}): ${stderr}`);
    }
    return stdout;
  }

  private run(
    command: string,
    args: string[],
    url: string,
    timeoutMs: number,
  ): Promise<CommandResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
      });
      const stdout: Buffer[] = [];
      let stdoutBytes = 0;
      let stderr = '';

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        if (stdoutBytes > MAX_OUTPUT_BYTES) {
          child.kill('SIGKILL');
          reject(new Error(`${command} produced too much output`));
          return;
        }
        stdout.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-4_000);
      });
      child.on('error', reject);
      child.on('close', (exitCode, signal) => {
        if (signal) {
          reject(new Error(`${command} was stopped by ${signal}`));
          return;
        }
        resolve({
          exitCode,
          stdout: Buffer.concat(stdout),
          // The address carries a signature that must not reach the logs
          stderr: stderr.replaceAll(url, '<input>').trim(),
        });
      });
    });
  }
}

function parseOutput(stdout: Buffer): ProbeOutput {
  try {
    return JSON.parse(stdout.toString() || '{}') as ProbeOutput;
  } catch (error) {
    throw new Error('ffprobe returned an unreadable output', { cause: error });
  }
}

/** A connection cut halfway also ends as "invalid data"; the log tells why. */
function hasNetworkFault(stderr: string): boolean {
  return /^\[(?:https?|tcp|tls) @/m.test(stderr);
}

function toProbeResult({ format, streams = [] }: ProbeOutput): ProbeResult {
  const container = format?.format_name ?? '';
  const durationSeconds = Number(format?.duration);
  const video = streams.find(
    (stream) =>
      stream.codec_type === 'video' && !stream.disposition?.attached_pic,
  );
  const audio = streams.find((stream) => stream.codec_type === 'audio');

  if (!video?.codec_name || !video.width || !video.height) {
    throw new InvalidMediaError('no video track');
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new InvalidMediaError('no duration');
  }
  if (
    container.includes('matroska') &&
    !WEBM_VIDEO_CODECS.includes(video.codec_name)
  ) {
    throw new InvalidMediaError(`codec ${video.codec_name} outside WebM`);
  }

  return {
    durationSeconds,
    metadata: {
      container,
      ...displaySize(video.width, video.height, video.side_data_list),
      video_codec: video.codec_name,
      audio_codec: audio?.codec_name ?? null,
      frame_rate: parseFrameRate(video.avg_frame_rate),
      bit_rate: Number(format?.bit_rate) || null,
    },
  };
}

/** Phones store an upright video lying down, with a rotation to apply. */
function displaySize(
  width: number,
  height: number,
  sideData: ProbeStream['side_data_list'] = [],
): Pick<VideoMetadata, 'width' | 'height'> {
  const rotation = sideData.find((data) => data.rotation)?.rotation ?? 0;
  return Math.abs(rotation) % 180 === 90
    ? { width: height, height: width }
    : { width, height };
}

/** ffprobe writes the rate as a fraction, such as `30000/1001`. */
function parseFrameRate(value = ''): number | null {
  const [numerator, denominator] = value.split('/').map(Number);
  const rate = numerator / denominator;
  return Number.isFinite(rate) && rate > 0 ? Number(rate.toFixed(3)) : null;
}
