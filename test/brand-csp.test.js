import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';

test('static public brand page restricts content to its exact style and local images', () => {
  const html = readFileSync(new URL('../public/brand/index.html', import.meta.url), 'utf8');
  const style = html.match(/<style>([\s\S]*?)<\/style>/);
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(style && csp);
  const hash = createHash('sha256').update(style[1]).digest('base64');
  assert.ok(csp[1].includes("default-src 'none'"));
  assert.ok(csp[1].includes("script-src 'none'"));
  assert.ok(csp[1].includes("style-src 'sha256-" + hash + "'"));
  assert.ok(csp[1].includes("img-src 'self'"));
  assert.ok(csp[1].includes("connect-src 'none'"));
  assert.ok(csp.index < style.index);
  assert.ok(html.includes('<meta name="referrer" content="no-referrer">'));
  assert.doesNotMatch(html, /<script\b|<iframe\b|\son[a-z]+\s*=|\sstyle\s*=|\b(?:src|href)="(?:https?:|\/\/)/i);
});
