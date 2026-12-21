import { VideoNotFoundException } from '../common/exceptions/domain.exception';
import { generateVideoSlug } from './video-slug';
import { VideoSlugPipe } from './video-slug.pipe';

describe('VideoSlugPipe', () => {
  const pipe = new VideoSlugPipe();

  it('should accept a generated slug', () => {
    const slug = generateVideoSlug();

    expect(pipe.transform(slug)).toBe(slug);
  });

  it.each(['short', 'a'.repeat(12), 'abcdefghij\u0000', 'abc/defghij'])(
    'should answer as not found for %j',
    (value) => {
      expect(() => pipe.transform(value)).toThrow(VideoNotFoundException);
    },
  );
});
