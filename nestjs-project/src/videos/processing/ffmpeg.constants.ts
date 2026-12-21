export const PROBE_TIMEOUT_MS = 60_000;
export const THUMBNAIL_TIMEOUT_MS = 120_000;
export const MAX_OUTPUT_BYTES = 20 * 1024 ** 2;

export const THUMBNAIL_MAX_WIDTH = 1280;
/** Preferred instant of the thumbnail; shorter videos use their middle. */
export const THUMBNAIL_POSITION_SECONDS = 1;

/** Applied to every input: an uploaded file must not open other addresses. */
export const INPUT_WHITELIST_ARGS = [
  '-protocol_whitelist',
  'http,https,tcp,tls',
  '-format_whitelist',
  'mov,matroska',
] as const;

// Codes of libavutil/error.h
const AVERROR_INVALIDDATA = -1094995529;
const AVERROR_EINVAL = -22; // format outside the whitelist
export const INVALID_MEDIA_CODES: readonly number[] = [
  AVERROR_INVALIDDATA,
  AVERROR_EINVAL,
];

/** Video codecs WebM allows; the same demuxer also reads other MKV files. */
export const WEBM_VIDEO_CODECS: readonly string[] = ['vp8', 'vp9', 'av1'];
