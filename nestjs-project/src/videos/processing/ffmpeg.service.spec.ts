import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { InvalidMediaError } from './ffmpeg.errors';
import { FfmpegService } from './ffmpeg.service';

jest.mock('node:child_process', () => ({ spawn: jest.fn() }));
const spawnMock = spawn as unknown as jest.Mock;

const URL = 'http://storage/video?X-Amz-Signature=secret';
const INVALID_DATA = {
  error: { code: -1094995529, string: 'Invalid data found' },
};

interface Outcome {
  stdout?: string | Buffer;
  stderr?: string;
  exitCode?: number | null;
  signal?: string | null;
}

/** Makes the next command finish with the given outcome. */
function mockCommand({
  stdout = '',
  stderr = '',
  exitCode = 0,
  signal = null,
}: Outcome): void {
  spawnMock.mockImplementationOnce(() => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: jest.fn(),
    });
    setImmediate(() => {
      child.stdout.emit('data', Buffer.from(stdout));
      child.stderr.emit('data', Buffer.from(stderr));
      child.emit('close', exitCode, signal);
    });
    return child;
  });
}

function probeOutput(overrides: {
  format?: object;
  video?: object | null;
}): string {
  const video = {
    codec_type: 'video',
    codec_name: 'h264',
    width: 1920,
    height: 1080,
    avg_frame_rate: '30000/1001',
    ...overrides.video,
  };
  return JSON.stringify({
    format: {
      format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
      duration: '12.5',
      bit_rate: '4500000',
      ...overrides.format,
    },
    streams: [
      { codec_type: 'audio', codec_name: 'aac' },
      ...(overrides.video === null ? [] : [video]),
    ],
  });
}

describe('FfmpegService', () => {
  const service = new FfmpegService();

  beforeEach(() => spawnMock.mockReset());

  describe('probe', () => {
    it('should read duration and metadata', async () => {
      mockCommand({ stdout: probeOutput({}) });

      await expect(service.probe(URL)).resolves.toEqual({
        durationSeconds: 12.5,
        metadata: {
          container: 'mov,mp4,m4a,3gp,3g2,mj2',
          width: 1920,
          height: 1080,
          video_codec: 'h264',
          audio_codec: 'aac',
          frame_rate: 29.97,
          bit_rate: 4_500_000,
        },
      });
    });

    it.each([
      [90, 1080, 1920],
      [-90, 1080, 1920],
      [270, 1080, 1920],
      [-270, 1080, 1920],
      [180, 1920, 1080],
      [0, 1920, 1080],
    ])(
      'should describe a video rotated by %d degrees as it is shown',
      async (rotation, width, height) => {
        const sideData = [
          { side_data_type: 'CPB properties' },
          { side_data_type: 'Display Matrix', rotation },
        ];
        mockCommand({
          stdout: probeOutput({ video: { side_data_list: sideData } }),
        });

        const { metadata } = await service.probe(URL);

        expect(metadata).toMatchObject({ width, height });
      },
    );

    it('should use null for what the file does not inform', async () => {
      mockCommand({
        stdout: probeOutput({
          format: { bit_rate: undefined },
          video: { avg_frame_rate: '0/0' },
        }),
      });

      const { metadata } = await service.probe(URL);

      expect(metadata.frame_rate).toBeNull();
      expect(metadata.bit_rate).toBeNull();
    });

    it.each([
      ['no video track', { video: null }],
      ['only a cover image', { video: { disposition: { attached_pic: 1 } } }],
      ['no duration', { format: { duration: undefined } }],
      ['H.264 in Matroska', { format: { format_name: 'matroska,webm' } }],
    ])('should refuse a file with %s', async (_case, overrides) => {
      mockCommand({ stdout: probeOutput(overrides) });

      await expect(service.probe(URL)).rejects.toThrow(InvalidMediaError);
    });

    it('should accept VP9 in the Matroska family as WebM', async () => {
      mockCommand({
        stdout: probeOutput({
          format: { format_name: 'matroska,webm' },
          video: { codec_name: 'vp9' },
        }),
      });

      await expect(service.probe(URL)).resolves.toBeDefined();
    });

    it('should report unreadable data as invalid media', async () => {
      mockCommand({ stdout: JSON.stringify(INVALID_DATA), exitCode: 1 });

      await expect(service.probe(URL)).rejects.toThrow(InvalidMediaError);
    });

    it.each<[string, Outcome]>([
      [
        'the storage answers 403',
        {
          stdout: JSON.stringify({
            error: { code: -858797304, string: 'Server returned 403' },
          }),
          exitCode: 1,
        },
      ],
      [
        'the connection is cut halfway',
        {
          stdout: JSON.stringify(INVALID_DATA),
          stderr: '[http @ 0x1] Stream ends prematurely at 10, should be 99',
          exitCode: 1,
        },
      ],
      ['the time limit is reached', { exitCode: null, signal: 'SIGKILL' }],
      ['the output is unreadable', { stdout: '{' }],
    ])('should not blame the file when %s', async (_case, outcome) => {
      mockCommand(outcome);

      const failure: unknown = await service
        .probe(URL)
        .catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toBeInstanceOf(InvalidMediaError);
    });

    it('should not leak the signed address in the error', async () => {
      mockCommand({ stderr: `${URL}: Connection refused`, exitCode: 1 });

      await expect(service.probe(URL)).rejects.toThrow(
        '<input>: Connection refused',
      );
    });
  });

  describe('extractThumbnail', () => {
    const positionOf = (call: number): string => {
      const args = (spawnMock.mock.calls as [string, string[]][])[call][1];
      return args[args.indexOf('-ss') + 1];
    };

    it.each([
      [60, '1.000'],
      [0.2, '0.100'],
    ])(
      'should take the frame of a %d s video at %s s',
      async (duration, position) => {
        mockCommand({ stdout: 'jpeg' });

        const thumbnail = await service.extractThumbnail(URL, duration);

        expect(thumbnail.toString()).toBe('jpeg');
        expect(positionOf(0)).toBe(position);
      },
    );

    it('should fall back to the first frame when there is none at that instant', async () => {
      mockCommand({});
      mockCommand({ stdout: 'jpeg' });

      await service.extractThumbnail(URL, 60);

      expect(positionOf(1)).toBe('0.000');
    });

    it('should report a video without any frame as invalid media', async () => {
      mockCommand({});
      mockCommand({});

      await expect(service.extractThumbnail(URL, 60)).rejects.toThrow(
        InvalidMediaError,
      );
    });
  });
});
