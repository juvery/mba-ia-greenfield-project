import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VIDEO = (seconds: number) => [
  '-f',
  'lavfi',
  '-i',
  `testsrc=duration=${seconds}:size=320x240:rate=30`,
];
const AUDIO = ['-f', 'lavfi', '-i', 'sine=duration=2'];
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];

const SAMPLES = {
  'video.mp4': [...VIDEO(2), ...AUDIO, ...H264, '-c:a', 'aac'],
  'silent.mov': [...VIDEO(2), ...H264],
  'video.webm': [...VIDEO(1), '-c:v', 'libvpx-vp9', '-deadline', 'realtime'],
  'video.mkv': [...VIDEO(1), ...H264],
  'rotated.mp4': [...VIDEO(1), ...H264],
  'short.mp4': [...VIDEO(0.2), ...H264],
  'audio.mp4': [...AUDIO, '-c:a', 'aac'],
  'video.avi': [...VIDEO(1), '-c:v', 'mpeg4'],
} as const;

/**
 * Applied to the finished file: FFmpeg 5 drops the rotation when it encodes and
 * writes it in a single command.
 */
const SECOND_PASS: { [name in keyof typeof SAMPLES]?: string[] } = {
  'rotated.mp4': ['-c', 'copy', '-metadata:s:v:0', 'rotate=90'],
};

/** Generates a small file with FFmpeg, so no media is kept in the repository. */
export function createSampleMedia(name: keyof typeof SAMPLES): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'sample-media-'));
  try {
    const path = join(dir, name);
    execFileSync('ffmpeg', ['-v', 'error', ...SAMPLES[name], path]);
    const secondPass = SECOND_PASS[name];
    if (!secondPass) return readFileSync(path);

    const finalPath = join(dir, `final-${name}`);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      path,
      ...secondPass,
      finalPath,
    ]);
    return readFileSync(finalPath);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

export function readImageSize(image: Buffer): {
  width: number;
  height: number;
} {
  const output = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_streams', '-of', 'json', '-'],
    { input: image },
  );
  const { streams } = JSON.parse(output.toString()) as {
    streams: { width: number; height: number }[];
  };
  const [{ width, height }] = streams;
  return { width, height };
}
