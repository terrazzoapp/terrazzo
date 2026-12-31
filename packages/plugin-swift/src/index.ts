import type { Plugin } from '@terrazzo/parser';
import { tokenToColor } from '@terrazzo/token-tools';
import Color from 'colorjs.io';

/* oxlint-disable require-await */

export const FORMAT = 'swift';

export interface SwiftPluginOptions {
  /**
   * Asset Catalog name
   * @default "Tokens"
   */
  catalogName?: string;
}

export interface ColorData {
  colors?: {
    appearances?: { appearance: string; value: string }[];
    color: {
      'color-space'?: string;
      components?: Record<string, string>;
    };
    idiom?: string;
  }[];
  info?: {
    author: string;
    version: number;
  };
}

export default function PluginSwift({ catalogName = 'Tokens' }: SwiftPluginOptions = {}): Plugin {
  return {
    name: '@terrazzo/plugin-swift',
    async transform({ tokens, setTransform }) {
      for (const [id, token] of Object.entries(tokens)) {
        switch (token.$type) {
          case 'color': {
            for (const [mode, modeValue] of Object.entries(token.mode)) {
              if (!modeValue) {
                continue;
              }
              const parsed = tokenToColor(modeValue.$value);
              const {
                coords: [red, green, blue],
                alpha,
              } = new Color(parsed.spaceId, parsed.coords, parsed.alpha).to('p3', {
                inGamut: true,
              });
              setTransform(id, {
                format: FORMAT,
                mode,
                value: {
                  red: toFloat(red),
                  green: toFloat(green),
                  blue: toFloat(blue),
                  alpha: toFloat(alpha),
                },
                meta: { 'token-listing': { name: `Color("${token.id}")` } },
              });
            }
            break;
          }

          // TODO: other types
        }
      }
    },
    async build({ getTransforms, outputFile }) {
      const catalog = `${catalogName.replace(/\.xcassets$/, '')}.xcassets`;
      for (const token of getTransforms({ id: '*', format: FORMAT, mode: '.' })) {
        const colorData: ColorData = {
          colors: [
            {
              color: {
                'color-space': 'display-p3',
                components: token.value as Record<string, string>,
              },
              idiom: 'universal',
            },
          ],
          info: { author: 'Terrazzo', version: 1 },
        };
        const [darkToken] = getTransforms({ id: token.token.id, format: FORMAT, mode: 'dark' });
        if (darkToken) {
          colorData.colors!.push({
            appearances: [{ appearance: 'luminosity', value: 'dark' }],
            color: {
              'color-space': 'display-p3',
              components: darkToken.value as Record<string, string>,
            },
            idiom: 'universal',
          });
        }
        outputFile(
          `${catalog}/${token.token.id}.colorset/Contents.json`,
          `${JSON.stringify(colorData, undefined, 2)}\n`,
        );
      }
    },
  };
}

/**
 * Round to 6 decimal places so output doesn't differ between platforms in the last digit,
 * and ensure all integers are represented as floats
 */
function toFloat(v: unknown): string {
  if (typeof v !== 'number') {
    return String(v);
  }
  const n = Number(v.toFixed(6));
  return n % 1 === 0 ? n.toFixed(1) : String(n);
}
