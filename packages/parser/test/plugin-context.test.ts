import { describe, expect, it } from 'vitest';
import { defineConfig } from '../src/index.js';

describe('PluginHookContext', () => {
  it('provides cwd to config()', () => {
    const cwd = new URL('file:///project/');
    let received: URL | undefined;
    defineConfig(
      {
        plugins: [
          {
            name: 'my-plugin',
            config(_config, context) {
              received = context.cwd;
            },
          },
        ],
      },
      { cwd },
    );
    expect(received).toEqual(cwd);
  });
});
