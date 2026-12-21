import { chatGptLinkPath } from '@sgi/contracts';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';

const pages = ['/account', chatGptLinkPath, '/login', '/session-expired'];
const asset =
  /^\/_next\/static\/(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_.-]+\.(?:css|js|woff2)$/u;

export type LabSite = (url: string, res: ServerResponse) => boolean;

// Only the four pre-rendered shells are served. They contain no session or catalog data.
// The client hydrates against this same origin. The SGI API authenticates all private reads.
export function loadLabSite(directory: string): LabSite {
  const files = new Map(
    pages.map((page) => {
      const html = readFileSync(
        join(directory, 'server', 'app', page.slice(1) + '.html'),
        'utf8',
      );
      const hashes = Array.from(
        html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/giu),
        ([, source]) =>
          "'sha256-" +
          createHash('sha256')
            .update(source ?? '')
            .digest('base64') +
          "'",
      );
      return [page, { html, hashes }] as const;
    }),
  );
  if (!files.get('/login')?.html.includes('Ensayo de catálogo para ChatGPT'))
    throw new Error('Missing dedicated lab web build.');
  return (url, res) => {
    const [path] = url.split('?');
    if (!path) return false;
    const page = files.get(path);
    if (page) {
      if (path === '/login') {
        const next = new URL(url, 'https://invalid.test').searchParams.getAll(
          'next',
        );
        if (
          next.length > 1 ||
          next.some(
            (v) =>
              v !== '/account' &&
              v !== chatGptLinkPath &&
              !v.startsWith(chatGptLinkPath + '?'),
          )
        )
          return false;
      }
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; script-src 'self' " +
          page.hashes.join(' '),
      );
      res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(page.html);
      return true;
    }
    if (!asset.test(path) || path.includes('..')) return false;
    const file = join(directory, path.slice('/_next/'.length));
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
    const mime = path.endsWith('.js')
      ? 'text/javascript'
      : path.endsWith('.css')
        ? 'text/css'
        : 'font/woff2';
    res.setHeader('Content-Type', mime);
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
    return true;
  };
}
