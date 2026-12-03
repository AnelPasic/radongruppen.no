import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { builderPageSchema, publicPath } from '../src/page-builder.ts';
import { assertInternalTargets } from '../src/lib/managed-pages.ts';
import { composeSiteChrome } from '../src/lib/site-chrome-content.ts';
import { products } from '../src/shop/cart.mjs';

const readJson = filename => JSON.parse(readFileSync(filename, 'utf8'));
const pageDir = 'src/content/pages/migrerte';
const sourcePages = [readJson('src/content/pages/home.json'),
  ...readdirSync(pageDir).map(file => readJson(join(pageDir, file)))];
const pages = sourcePages.map(page => builderPageSchema.parse(page));
const header = readJson('src/content/site-chrome/header.json');
const footer = readJson('src/content/site-chrome/footer.json');
const appearance = readJson('src/content/site-chrome/appearance.json');

test('every legacy URL maps to one validated MWS page and all three products have existing URLs', () => {
  const paths = pages.map(page => publicPath(page.slug));
  assert.equal(new Set(paths).size, paths.length);
  for (const url of readJson('src/content/legacy-urls.json')) assert.ok(paths.includes(url), url);
  for (const product of products) assert.ok(paths.includes('/' + product.slug));
  assertInternalTargets(pages, [...pages, header, footer]);
});

test('site chrome preserves existing menu items and exposes search and the cart separately', () => {
  const chrome = composeSiteChrome(header, footer, appearance);
  assert.deepEqual(chrome.navigation.map(item => [item.label, item.href, item.links.map(link => link.href).filter(path => path !== item.href)]), [
    ['Produkter og tjenester', '/produkter', ['/produkter/radonmaling', '/produkter/befaring', '/produkter/tiltak', '/produkter/kurs']],
    ['Løsninger', '/losninger', ['/losninger/radon-i-borettslag', '/losninger/radon-i-utleieleilighet']],
    ['Ressurser', '/ressurser', ['/ressurser/radonvitenskap', '/ressurser/myndighetene']],
    ['Kontakt Oss', '/kontakt-oss', ['/kontakt-oss/om-oss']],
  ]);
  assert.equal(chrome.search.mode, 'pagefind');
  assert.equal(chrome.primaryCta.href, '/handlekurv');
  assert.equal(chrome.themes.defaultMode, 'light');
});

test('CMS retains edited page content without changing the migration URLs and every legacy redirect has a local target', () => {
  const cms = parse(readFileSync('.pages.yml', 'utf8'), { maxAliasCount: 10_000 });
  const collection = cms.content.find(item => item.name === 'migratedPages');
  assert.equal(collection.path, pageDir);
  assert.equal(collection.fields.find(field => field.name === 'slug').readonly, true);
  assert.equal(collection.operations.delete, false);
  const redirects = readFileSync('public/_redirects', 'utf8').trim().split(/\r?\n/);
  assert.equal(redirects.length, 51);
  for (const redirect of redirects) {
    const [original, target, status] = redirect.split(' ');
    assert.ok(original.startsWith('/'));
    assert.equal(status, '301');
    assert.ok(existsSync('public' + target), target);
  }
});

test('migrated paragraphs and listing visuals can be saved by Pages CMS list fields', () => {
  for (const page of sourcePages) {
    for (const section of page.sections ?? []) {
      if (section._block === 'content' && section.body !== undefined) {
        assert.ok(Array.isArray(section.body), page.slug + '#' + section.id + ' body');
      }
    }
    if (page.listing?.visual) assert.ok(Array.isArray(page.listing.visual), page.slug + ' listing visual');
  }
});
