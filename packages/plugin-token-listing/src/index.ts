import type { ConfigInit, Plugin } from '@terrazzo/parser';
import getBuild from './build.js';
import type { TokenListingPluginOptions } from './lib.js';

export * from './lib.js';

export default function tokenListingPlugin(options: TokenListingPluginOptions): Plugin {
  let config: ConfigInit;
  return {
    name: '@terrazzo/plugin-token-listing',
    enforce: 'post',
    config(userConfig) {
      config = userConfig;
    },
    build: getBuild(options, () => config),
  };
}
