/**
 * @jest-environment node
 * @file Exercises the generated dist middleware with a loopback HTTP server.
 */

import fs from 'fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';

const sprite = '<svg></svg>';
const earlyChunk = 'hello';
const lateChunk = 'world';
const fallback = 'fallthrough';

describe('generated dist files middleware', () => {
  let project;
  let server;
  let asset;
  const next = jest.fn();

  beforeAll(async () => {
    project = fs.mkdtempSync(join(tmpdir(), 'emulsify-static-assets-'));
    fs.mkdirSync(join(project, 'dist/assets/subdir'), { recursive: true });
    fs.writeFileSync(join(project, 'dist/assets/icons.svg'), sprite);
    fs.writeFileSync(join(project, 'dist/assets/empty.txt'), '');
    fs.writeFileSync(join(project, 'dist/outside.svg'), sprite);
    fs.writeFileSync(join(project, 'dist/theme.css'), 'body { color: black; }');
    asset = join(project, 'dist/assets/media.txt');
    fs.writeFileSync(asset, earlyChunk + lateChunk);

    const cwd = jest.spyOn(process, 'cwd').mockReturnValue(project);
    let plugin;
    try {
      const { makeGeneratedDistFilesPlugin } =
        await import('./main-static-assets.js');
      plugin = makeGeneratedDistFilesPlugin();
    } finally {
      cwd.mockRestore();
    }

    let middleware;
    plugin.configureServer({
      middlewares: {
        use(handler) {
          middleware = handler;
        },
      },
      watcher: { add() {} },
    });

    server = createServer((req, res) => {
      middleware(req, res, () => {
        next(req.url);
        res.writeHead(404, {
          'Content-Length': Buffer.byteLength(fallback),
          'Content-Type': 'text/plain',
        });
        res.end(fallback);
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  });

  afterEach(() => {
    next.mockClear();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (server?.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (project) fs.rmSync(project, { recursive: true, force: true });
  });

  function fetchAsset(path, { method = 'GET', onChunk, onRequest } = {}) {
    return new Promise((resolve, reject) => {
      const client = request(
        { hostname: '127.0.0.1', port: server.address().port, method, path },
        (response) => {
          const chunks = [];
          const finish = () =>
            resolve({
              status: response.statusCode,
              headers: response.headers,
              body: Buffer.concat(chunks).toString(),
              complete: response.complete,
            });

          response.on('data', (chunk) => {
            chunks.push(chunk);
            onChunk?.(chunk, response);
          });
          response.once('end', finish);
          response.once('aborted', finish);
          response.once('error', (error) => {
            if (response.aborted) finish();
            else reject(error);
          });
        },
      );

      client.once('error', reject);
      client.setTimeout(2000, () => {
        client.destroy(new Error('Timed out waiting for generated asset'));
      });
      onRequest?.(client);
      client.end();
    });
  }

  it.each(['/icons.svg', '/assets/icons.svg', '/dist/assets/icons.svg'])(
    'serves GET %s with the existing content type, length, and bytes',
    async (url) => {
      const result = await fetchAsset(url);
      expect(result).toMatchObject({
        status: 200,
        headers: {
          'content-type': 'image/svg+xml; charset=utf-8',
          'content-length': String(Buffer.byteLength(sprite)),
        },
        body: sprite,
        complete: true,
      });
      expect(next).not.toHaveBeenCalled();
    },
  );

  it('completes an empty GET response', async () => {
    const result = await fetchAsset('/assets/empty.txt');

    expect(result).toMatchObject({
      status: 200,
      headers: { 'content-length': '0' },
      body: '',
      complete: true,
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('serves HEAD headers without opening a body stream or reading the file', async () => {
    const createReadStream = jest.spyOn(fs, 'createReadStream');
    const readFileSync = jest.spyOn(fs, 'readFileSync');

    const result = await fetchAsset('/assets/media.txt', { method: 'HEAD' });

    expect(result).toMatchObject({
      status: 200,
      headers: {
        'content-length': String(earlyChunk.length + lateChunk.length),
      },
      body: '',
    });
    expect(createReadStream).not.toHaveBeenCalled();
    expect(readFileSync.mock.calls.some(([file]) => file === asset)).toBe(
      false,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it.each([
    ['/assets/missing.svg', 'GET'],
    ['/assets/subdir', 'GET'],
    ['/assets/%2e%2e%2foutside.svg', 'GET'],
    ['/dist/theme.css', 'GET'],
    ['/icons.svg', 'POST'],
    ['/assets/%E0%A4%A', 'GET'],
  ])('falls through for %s with method %s', async (url, method) => {
    const result = await fetchAsset(url, { method });

    expect(result).toMatchObject({ status: 404, body: fallback });
    expect(next.mock.calls).toEqual([[url]]);
  });

  it('sends the first body chunk before the source finishes', async () => {
    const source = new PassThrough();
    const open = jest.spyOn(fs, 'createReadStream').mockReturnValueOnce(source);
    const readFileSync = jest.spyOn(fs, 'readFileSync');
    source.write(earlyChunk);
    const onChunk = jest
      .fn()
      .mockImplementationOnce(() => source.end(lateChunk));

    const result = await fetchAsset('/assets/media.txt', { onChunk });

    expect(open.mock.calls.map(([file]) => file)).toEqual([asset]);
    expect(readFileSync.mock.calls.some(([file]) => file === asset)).toBe(
      false,
    );
    expect(onChunk.mock.calls[0][0].toString()).toBe(earlyChunk);
    expect(result).toMatchObject({
      status: 200,
      body: earlyChunk + lateChunk,
      complete: true,
    });
    expect(next).not.toHaveBeenCalled();
  });

  it.each([
    ['before data is available', false],
    ['while handing off readable data', true],
  ])('falls through once when a read fails %s', async (_scenario, readable) => {
    jest.spyOn(fs, 'createReadStream').mockImplementationOnce(() => {
      const source = new PassThrough();
      const fail = () =>
        source.destroy(new Error('read failed before headers'));
      if (readable) {
        source.once('readable', () => process.nextTick(fail));
        source.write(earlyChunk);
      } else {
        setImmediate(fail);
      }
      return source;
    });

    const result = await fetchAsset('/assets/media.txt');

    expect(result).toMatchObject({
      status: 404,
      body: fallback,
      complete: true,
    });
    expect(next.mock.calls).toEqual([['/assets/media.txt']]);
  });

  it('closes a partial response after a read error and continues serving', async () => {
    const source = new PassThrough();
    const open = jest.spyOn(fs, 'createReadStream').mockReturnValueOnce(source);
    source.write(earlyChunk);
    const onChunk = () => {
      if (open.mock.calls.length)
        source.destroy(new Error('read failed after data'));
    };

    const result = await fetchAsset('/assets/media.txt', { onChunk });

    expect(result).toMatchObject({
      status: 200,
      body: earlyChunk,
      complete: false,
    });
    expect(next).not.toHaveBeenCalled();
    expect((await fetchAsset('/icons.svg')).body).toBe(sprite);
  });

  it('closes the source after the client disconnects', async () => {
    const source = new PassThrough();
    const closed = new Promise((resolve) => source.once('close', resolve));
    const open = jest.spyOn(fs, 'createReadStream').mockReturnValueOnce(source);
    source.write(earlyChunk);

    await fetchAsset('/assets/media.txt', {
      onChunk: (_chunk, response) => response.destroy(),
    });

    expect(open).toHaveBeenCalledTimes(1);
    await closed;
    expect(source.destroyed).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it('closes the source if the client disconnects before the first read', async () => {
    const source = new PassThrough();
    const closed = new Promise((resolve) => source.once('close', resolve));
    const opened = new Promise((resolve) => {
      jest.spyOn(fs, 'createReadStream').mockImplementationOnce(() => {
        resolve(true);
        return source;
      });
    });
    let client;
    const response = fetchAsset('/assets/media.txt', {
      onRequest: (request) => {
        client = request;
      },
    });

    expect(await Promise.race([opened, response.then(() => false)])).toBe(true);
    client.destroy();

    await expect(response).rejects.toMatchObject({ code: 'ECONNRESET' });
    await closed;
    expect(source.destroyed).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });
});
