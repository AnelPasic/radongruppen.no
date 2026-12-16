import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { builderPageSchema, publicPath, validateSharedContentEntries, resolveSections } from '../src/page-builder.ts';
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
const paths = pages.map(page => publicPath(page.slug));
const redirects = readFileSync('public/_redirects', 'utf8').trim().split(/\r?\n/).map(line => line.split(' '));

test('every legacy URL resolves to a validated page directly or through a permanent redirect', () => {
  assert.equal(new Set(paths).size, paths.length);
  for (const url of readJson('src/content/legacy-urls.json')) {
    const redirect = redirects.find(([original]) => original === url);
    if (redirect) {
      const [, target, status] = redirect;
      assert.equal(status, '301', url);
      assert.ok(paths.includes(target), target);
      assert.ok(!paths.includes(url), url);
    } else {
      assert.ok(paths.includes(url), url);
    }
  }
  for (const product of products) assert.ok(paths.includes('/' + product.slug));
  assertInternalTargets(pages, [...pages, header, footer]);
});

test('site chrome preserves existing menu items and exposes search and the cart separately', () => {
  const chrome = composeSiteChrome(header, footer, appearance);
  const menu = chrome.navigation.map(item => {
    const children = item.kind === 'dropdown' ? item.links.map(link => link.href).filter(path => path !== item.href) : [];
    return [item.label, item.href, children];
  });
  assert.deepEqual(menu, [
    ['Produkter og tjenester', '/produkter', ['/produkter/radonmaling', '/produkter/befaring', '/produkter/tiltak', '/produkter/kurs']],
    ['Løsninger', '/losninger', ['/losninger/radon-i-borettslag', '/losninger/radon-i-utleieleilighet']],
    ['Ressurser', '/ressurser', ['/ressurser/radonvitenskap', '/ressurser/myndighetene']],
    ['Om oss', '/kontakt-oss/om-oss', []],
    ['Kontakt Oss', '/kontakt-oss', []],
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
  assert.equal(redirects.filter(([, target]) => !paths.includes(target)).length, 51);
  assert.equal(new Set(redirects.map(([original]) => original)).size, redirects.length);
  for (const [original, target, status] of redirects) {
    assert.ok(original.startsWith('/'));
    assert.equal(status, '301');
    assert.ok(paths.includes(target) || existsSync('public' + target), target);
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

test('migrated information sections share common DSA text and resolve left-aligned native content cards', () => {
  const sharedDir = 'src/content/global-content';
  const shared = validateSharedContentEntries(Object.fromEntries(
    readdirSync(sharedDir).filter(file => file.endsWith('.json')).map(file => [file, readJson(join(sharedDir, file))])
  ));
  const masters = readJson('src/content/global-masters.json');
  assert.equal(shared.informasjon.items.length, 4);
  assert.ok(shared['radon-og-myndighetene']);
  for (const page of pages) {
    const sections = resolveSections(page, masters, pages, [], shared);
    for (const item of sections) {
      if (item.type === 'content' || item.type === 'pageList') assert.equal(item.section.headingAlign, 'left', page.slug);
    }
    const placements = page.sections.filter(s => s._block === 'sharedContent' && s.entry === 'radon-og-myndighetene');
    assert.ok(placements.length <= 1, page.slug);
    for (const local of page.sections.filter(s => s._block === 'content')) {
      assert.ok(!JSON.stringify(local).includes('har laget grenseverdier, forskrifter og anbefalinger.'), page.slug);
    }
  }
  for (const [slug, count] of [['losninger', 5], ['losninger/radon-i-utleieleilighet', 6], ['losninger/radon-i-borettslag', 4], ['produkter/radonmaling', 6]]) {
    const page = pages.find(p => p.slug === slug);
    assert.equal(page.sections.find(s => s._block === 'content' && s.id === 'informasjon').items.length, count, slug);
  }
  assertInternalTargets(pages, Object.values(shared));
});
