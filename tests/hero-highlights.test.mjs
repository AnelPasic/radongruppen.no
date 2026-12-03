import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import YAML from 'yaml';
import {builderPageSchema} from '../src/page-builder.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const source=JSON.parse(read('src/content/pages/home.json'));

test('Highlights remain optional and do not change existing starter content',()=>{
 const plain=builderPageSchema.parse(source);
 assert.equal(plain.hero.highlights,undefined);
 assert.ok(!Object.hasOwn(source.hero,'highlights'));
 const edited={...source,hero:{...source.hero,highlights:['Med i alle pakker','Fra 4 500 kr/mnd','Velg omfang']}};
 const parsed=builderPageSchema.parse(edited);
 assert.deepEqual(parsed.hero.highlights,edited.hero.highlights);
 assert.equal(builderPageSchema.safeParse({...source,hero:{...source.hero,highlights:['']}}).success,false);
 assert.equal(builderPageSchema.safeParse({...source,hero:{...source.hero,highlights:Array(5).fill('Løfte')}}).success,false);
 assert.equal(builderPageSchema.safeParse({...source,hero:{...source.hero,highlights:['x'.repeat(111)]}}).success,false);
});
test('Hero checks are editable in CMS and rendered only from source',()=>{
 const cms=YAML.parse(read('.pages.yml'));
 const fields=cms.components.standardPageHero.fields;
 const secondary=fields.findIndex(field=>field.name==='secondaryCta');
 assert.ok(secondary>0);
 assert.deepEqual(fields.slice(secondary-1,secondary+2).map(field=>field.name),['primaryCta','secondaryCta','highlights']);
 const list=fields[secondary+1];
 assert.equal(list.type,'string');
 assert.equal(list.list.max,4);
 assert.ok(!list.required);
 const hero=read('src/components/Hero.astro');
 const css=read('src/styles/compositions/hero.css');
 assert.match(hero,/highlights/);
 assert.match(hero,/hero-checklist/);
 assert.match(hero,/aria-hidden="true"/);
 assert.match(css,/\.hero-checklist/);
 assert.doesNotMatch(hero,/Inngår i alle pakker|4 500|ChatGPT Ads/);
});
