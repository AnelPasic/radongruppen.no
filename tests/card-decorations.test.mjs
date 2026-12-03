import { resolvePageList } from '../src/page-builder.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { cardDecorationSchema, badgeClasses } from '../src/lib/card-decoration.ts';
import { PHOSPHOR_ICON_NAMES } from '../src/lib/phosphor-icon-names.ts';

const read = path => readFileSync(path, 'utf8');
const cms = YAML.parse(read('.pages.yml'));

test('card icon names use the full installed catalog and badge classes are allowlisted', () => {
  assert.ok(PHOSPHOR_ICON_NAMES.length > 1000);
  assert.deepEqual(cms.components.cardBadgeClass.options.values.map(option => option.name), [...badgeClasses]);
  for (const iconName of ['lightning', 'map-pin', 'meta-logo', 'anchor-simple']) {
    assert.equal(cardDecorationSchema.parse({iconName}).iconName, iconName);
  }
  assert.equal(cardDecorationSchema.parse({iconName:' ', badge:'', badgeClass:null}).badge, undefined);
  assert.equal(cardDecorationSchema.safeParse({iconName:'../../asset'}).success, false);
  assert.equal(cardDecorationSchema.safeParse({iconName:'not-a-phosphor-icon'}).success, false);
  assert.equal(cardDecorationSchema.safeParse({badgeClass:'badge-success hidden'}).success, false);
});

test('manual URL cards retain their CMS badge and icon through the PageList resolver', () => {
  const entry = {_block:'url', href:'/om/', title:'Eksempel', iconName:'lightning', badge:'Valgt', badgeClass:'badge-warning',badgeStyle:'badge-outline',badgeSize:'badge-xl'};
  const [item] = resolvePageList({mode:'manual',entries:[entry,{_block:'url',href:'/kontakt/',title:'Kontakt'}]},[]);
  assert.equal(item.iconName,entry.iconName);
  assert.equal(item.badge,entry.badge);
  assert.equal(item.badgeClass,entry.badgeClass);
  assert.equal(item.badgeStyle,entry.badgeStyle);
  assert.equal(item.badgeSize,entry.badgeSize);
  assert.equal(item.href,entry.href);
});
