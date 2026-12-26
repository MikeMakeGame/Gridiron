// The small text helpers: the cases where rounding could print a time or an age that doesn't exist.
import { describe, expect, it } from 'vitest';
import { ageText, lengthText, wpText } from '../src/format';

describe('lengthText', () => {
  it('rounds to the second before splitting, so a minute never reads 0:60', () => {
    expect(lengthText(59.6)).toBe('1:00');
    expect(lengthText(119.5)).toBe('2:00');
    expect(lengthText(59.4)).toBe('0:59');
  });

  it('pads the seconds', () => {
    expect(lengthText(0)).toBe('0:00');
    expect(lengthText(65)).toBe('1:05');
  });
});

describe('ageText and wpText', () => {
  it('steps from seconds to minutes to hours', () => {
    expect([ageText(45_000), ageText(59_600), ageText(180_000), ageText(7_200_000)]).toEqual(['45s', '1m', '3m', '2h']);
  });

  it('never calls a live game 100% or 0%', () => {
    expect([wpText(0.999), wpText(0.001), wpText(0.999, true), wpText(0.5)]).toEqual(['>99%', '<1%', '100%', '50%']);
  });
});
