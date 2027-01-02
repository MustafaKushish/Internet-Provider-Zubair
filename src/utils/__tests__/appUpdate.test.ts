import { describe, expect, it } from 'vitest';
import { buildTag, checkForUpdate } from '../appUpdate';

const page = (js: string, css = 'index-C1.css') => `<!doctype html><html><head><link rel="manifest" href="/manifest.webmanifest" />
  <script type="module" crossorigin src="/assets/${js}"></script>
  <link rel="modulepreload" crossorigin href="/assets/vendor-X.js">
  <link rel="stylesheet" crossorigin href="/assets/${css}"></head><body></body></html>`;
const serve = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;

describe('app update check', () => {
  const running = buildTag(page('index-A1.js').replaceAll(' crossorigin', ' crossorigin=""')); // كما يكتبها المتصفح
  it('reads the main files only', () => {
    expect(running).toBe('/assets/index-A1.js|/assets/index-C1.css');
  });
  it('finds a new script or a new stylesheet', async () => {
    expect(await checkForUpdate(running, serve(page('index-A1.js')))).toBe(false);
    expect(await checkForUpdate(running, serve(page('index-B2.js')))).toBe(true);
    expect(await checkForUpdate(running, serve(page('index-A1.js', 'index-C2.css')))).toBe(true);
  });
  it('never reports an update for errors, other pages or no internet', async () => {
    expect(await checkForUpdate(running, serve(page('index-B2.js'), 503))).toBe(false);
    expect(await checkForUpdate(running, serve('<html><body>Wi-Fi login</body></html>'))).toBe(false);
    expect(await checkForUpdate(running, (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBe(false);
  });
  it('is off in development', () => {
    expect(buildTag('<script type="module" src="/src/main.tsx"></script>')).toBe('');
  });
});
