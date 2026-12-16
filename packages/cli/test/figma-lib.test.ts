import { afterAll, describe, expect, it, vi } from 'vitest';
import { getFileLocalVariables, getFilePublishedVariables } from '../src/import/figma/lib.js';

vi.stubEnv('FIGMA_ACCESS_TOKEN', 'fig_fake_token');

const originalFetch = globalThis.fetch;
const FILE_KEY = 'AaAaAaAaAaAaAaAaAa';
const REFUSAL = JSON.stringify({
  status: 403,
  error: true,
  message:
    'Invalid scope(s): file_content:read. This endpoint requires the file_variables:read scope',
});

describe('Figma variables requests', () => {
  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it.each([
    ['local', getFileLocalVariables],
    ['published', getFilePublishedVariables],
  ])('reports the body Figma refused a %s variables request with', async (_, request) => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(REFUSAL, { status: 403 }));
    const messages: string[] = [];
    const logger = {
      error({ message }: { message: string }) {
        messages.push(message);
        throw new Error(message);
      },
      warn() {},
      info() {},
      success() {},
    } as never;

    await expect(request(FILE_KEY, { logger })).rejects.toThrow();
    expect(messages).toEqual([`403 ${REFUSAL}`]);
  });
});
