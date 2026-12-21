import { generateVideoSlug } from './video-slug';

describe('generateVideoSlug', () => {
  it('should return 11 URL-safe characters, different every time', () => {
    const slugs = Array.from({ length: 1_000 }, () => generateVideoSlug());

    expect(slugs.every((slug) => /^[A-Za-z0-9_-]{11}$/.test(slug))).toBe(true);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
