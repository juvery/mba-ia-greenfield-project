import { countParts, partSize } from './upload-parts.util';

const MIB = 1024 ** 2;
const TEN_GIB = 10 * 1024 ** 3;

describe('upload parts', () => {
  it.each([
    [1, 1],
    [64 * MIB, 1],
    [64 * MIB + 1, 2],
    [TEN_GIB, 160],
  ])('should split %d bytes into %d part(s)', (sizeBytes, expected) => {
    expect(countParts(sizeBytes)).toBe(expected);
  });

  it('should give the remaining bytes to the last part', () => {
    expect(partSize(1, 64 * MIB + 1)).toBe(64 * MIB);
    expect(partSize(2, 64 * MIB + 1)).toBe(1);
    expect(partSize(160, TEN_GIB)).toBe(64 * MIB);
    expect(partSize(1, 10)).toBe(10);
  });
});
