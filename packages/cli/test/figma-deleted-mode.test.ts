import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getVariables } from '../src/import/figma/variables.js';

vi.stubEnv('FIGMA_ACCESS_TOKEN', 'fig_fake_token');

const originalFetch = globalThis.fetch;
const FILE_KEY = 'AaAaAaAaAaAaAaAaAa';
const THEME_ID = 'VariableCollectionId:theme/1:1';
const BASE_ID = 'VariableCollectionId:base/1:2';
const LIGHT = '1:0';
const DARK = '1:1';
const BASE = '2:0';
/** A mode deleted from its collection; Figma keeps the values stored under it. */
const DELETED = '9:9';

const RED = { r: 1, g: 0, b: 0, a: 1 };

function variable({
  id,
  collection,
  valuesByMode,
}: {
  id: string;
  collection: string;
  valuesByMode: Record<string, unknown>;
}) {
  return {
    id: `VariableID:${id}`,
    key: `${id}-key`,
    name: id,
    variableCollectionId: collection,
    resolvedType: 'COLOR',
    hiddenFromPublishing: false,
    valuesByMode,
    description: '',
    codeSyntax: {},
  };
}

const localVariablesResponse = {
  status: 200,
  error: false,
  meta: {
    variableCollections: {
      [THEME_ID]: {
        id: THEME_ID,
        name: 'theme',
        defaultModeId: LIGHT,
        remote: false,
        hiddenFromPublishing: false,
        modes: [
          { modeId: LIGHT, name: 'light' },
          { modeId: DARK, name: 'dark' },
        ],
      },
      [BASE_ID]: {
        id: BASE_ID,
        name: 'base',
        defaultModeId: BASE,
        remote: false,
        hiddenFromPublishing: false,
        modes: [{ modeId: BASE, name: 'default' }],
      },
    },
    variables: {
      'VariableID:bg': variable({
        id: 'bg',
        collection: THEME_ID,
        valuesByMode: {
          [LIGHT]: { r: 1, g: 1, b: 1, a: 1 },
          [DARK]: { r: 0, g: 0, b: 0, a: 1 },
          [DELETED]: RED,
        },
      }),
      // The leftover value comes after the live one, so it is written last.
      'VariableID:brand': variable({
        id: 'brand',
        collection: BASE_ID,
        valuesByMode: {
          [BASE]: { r: 0, g: 0, b: 1, a: 1 },
          [DELETED]: RED,
        },
      }),
    },
  },
};

function importVariables() {
  return getVariables(FILE_KEY, {
    logger: { error() {}, warn() {}, info() {}, success() {} } as never,
    unpublished: true,
    matchers: { fontFamily: undefined, fontWeight: undefined, number: undefined },
  });
}

describe('getVariables with values under a deleted mode', () => {
  beforeEach(() => {
    globalThis.fetch = vi
      .fn()
      .mockImplementation(() => Promise.resolve(Response.json(localVariablesResponse)));
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('emits no context for the deleted mode', async () => {
    const { code } = await importVariables();
    expect(Object.keys(code.modifiers.theme.contexts)).toEqual(['light', 'dark']);
  });

  it('keeps the live value in a single-mode collection', async () => {
    const { code } = await importVariables();
    expect(code.sets.base.sources[0].brand.$value).toEqual({
      colorSpace: 'srgb',
      components: [0, 0, 1],
      alpha: 1,
    });
  });
});
