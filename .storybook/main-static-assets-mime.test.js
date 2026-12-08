/**
 * @file Verify generated dist asset media types through the Storybook middleware.
 */

import fs from 'node:fs';

import { makeGeneratedDistFilesPlugin } from './main-static-assets.js';

describe('generated Storybook asset media types', () => {
  let middleware;

  beforeAll(() => {
    makeGeneratedDistFilesPlugin().configureServer({
      middlewares: {
        use(handler) {
          middleware = handler;
        },
      },
      watcher: { add: jest.fn() },
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['avif', 'image/avif'],
    ['ico', 'image/vnd.microsoft.icon'],
    ['ttf', 'font/ttf'],
    ['otf', 'font/otf'],
    ['eot', 'application/vnd.ms-fontobject'],
    ['mp4', 'video/mp4'],
    ['webm', 'video/webm'],
    ['mp3', 'audio/mpeg'],
    ['wav', 'audio/wav'],
    ['ogg', 'audio/ogg'],
    ['pdf', 'application/pdf'],
    ['txt', 'text/plain; charset=utf-8'],
    ['map', 'application/json; charset=utf-8'],
    ['mjs', 'text/javascript; charset=utf-8'],
    ['wasm', 'application/wasm'],
    ['unknown', 'application/octet-stream'],
  ])('serves .%s with Content-Type %s', async (extension, type) => {
    jest.spyOn(fs, 'statSync').mockReturnValue({ isFile: () => true, size: 1 });
    const response = { setHeader: jest.fn(), end: jest.fn() };
    const next = jest.fn();

    await middleware(
      { method: 'HEAD', url: `/assets/generated.${extension}` },
      response,
      next,
    );

    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', type);
    expect(next).not.toHaveBeenCalled();
  });
});
