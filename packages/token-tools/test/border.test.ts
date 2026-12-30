import { describe, expect, it } from 'vitest';
import { transformBorder } from '../src/css/border.js';
import type { TransformCSSValueOptions } from '../src/css/css-types.js';

const options: TransformCSSValueOptions = { tokensSet: {}, permutation: {} };

describe('transformBorder', () => {
  it('formats an in-gamut border as a single value', () => {
    const token = {
      $type: 'border',
      $value: {
        color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 1 },
        width: { value: 1, unit: 'px' },
        style: 'solid',
      },
    } as any;

    expect(transformBorder(token, options)).toBe('1px solid rgb(0% 0% 0%)');
  });

  it('returns wide-gamut values for an inline color outside sRGB', () => {
    const token = {
      $type: 'border',
      $value: {
        color: { colorSpace: 'oklch', components: [0.7, 0.4, 150] },
        width: { value: 1, unit: 'px' },
        style: 'solid',
      },
    } as any;

    expect(transformBorder(token, options)).toEqual({
      '.': '1px solid oklch(70% 0.4 150)',
      srgb: '1px solid oklch(70.91% 0.2104 147.1)',
      p3: '1px solid oklch(70.77% 0.2878 147.9)',
      rec2020: '1px solid oklch(70.12% 0.3839 151.7)',
    });
  });
});
