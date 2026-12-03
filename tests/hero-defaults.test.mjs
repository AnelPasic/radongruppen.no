import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import YAML from 'yaml';
import {heroDefaultsSchema, heroLayoutChoiceSchema, heroActionAppearanceFields, resolveHeroDefaults} from '../src/lib/hero-defaults.ts';
import {z} from 'astro/zod';

const original={layout:'default',surface:'default',title:'Keep copy',visual:{kind:'none'},primaryCta:{label:'Go',href:'/kontakt/'},secondaryCta:{label:'Read',href:'/innsikt/'}};
const defaults=heroDefaultsSchema.parse({layout:'split-left',surface:'secondary',primaryCta:{buttonStyle:'btn-accent',iconName:'chart-bar'},secondaryCta:{buttonStyle:'btn-outline',iconName:'arrow-right'}});
test('Hero defaults inherit per field, preserve source data and never create an action',()=>{
 const before=JSON.stringify(original),result=resolveHeroDefaults(original,defaults);
 assert.equal(result.layout,'split-left');assert.equal(result.surface,'secondary');
 assert.equal(result.primaryCta.buttonStyle,'btn-accent');assert.equal(result.primaryCta.iconName,'chart-bar');
 assert.equal(result.secondaryCta.buttonStyle,'btn-outline');assert.equal(result.secondaryCta.iconName,'arrow-right');
 assert.equal(result.primaryCta.href,original.primaryCta.href);assert.equal(result.title,original.title);
 assert.equal(JSON.stringify(original),before);
 assert.equal(resolveHeroDefaults({layout:'default'},defaults).primaryCta,undefined);
 assert.equal(resolveHeroDefaults({layout:'default'},defaults).secondaryCta,undefined);
});
test('Page Hero choices override global choices independently; empty fields inherit',()=>{
 const local={...original,layout:'centered-none',surface:'info',primaryCta:{...original.primaryCta,buttonStyle:'btn-secondary',iconName:'map-pin'},secondaryCta:{...original.secondaryCta,buttonStyle:'default'}};
 const result=resolveHeroDefaults(local,defaults);
 assert.equal(result.layout,'centered-none');assert.equal(result.surface,'info');
 assert.equal(result.primaryCta.buttonStyle,'btn-secondary');assert.equal(result.primaryCta.iconName,'map-pin');
 assert.equal(result.secondaryCta.buttonStyle,'btn-outline');
 assert.equal(resolveHeroDefaults({layout:heroLayoutChoiceSchema.parse('')}).layout,'split-right');
 assert.deepEqual(resolveHeroDefaults(original).primaryCta,original.primaryCta);
});
test('Hero settings validate layout, classes and installed Phosphor names',()=>{
 for(const input of [{layout:'raw-css'},{surface:'purple'},{primaryCta:{buttonStyle:'bad-class'}},{secondaryCta:{iconName:'unknown-icon-123'}}])
  assert.equal(heroDefaultsSchema.safeParse(input).success,false);
 const fields=z.object(heroActionAppearanceFields);
 assert.deepEqual(fields.parse({iconName:' chart-bar ',buttonStyle:'btn-primary'}),{iconName:'chart-bar',buttonStyle:'btn-primary'});
 assert.equal(fields.parse({iconName:'',buttonStyle:''}).iconName,undefined);
 assert.equal(heroDefaultsSchema.parse({}).primaryCta,undefined);
});
test('CMS exposes all six Hero defaults and appearance fields on page actions',()=>{
 const app=new URL('../',import.meta.url),oslo=existsSync(new URL('../.pages.yml',app));
 const cms=YAML.parse(readFileSync(new URL(oslo?'../.pages.yml':'.pages.yml',app),'utf8'));
 const appearance=cms.content.flatMap(entry=>entry.items??[entry]).find(entry=>entry.name==='siteAppearance');
 const resolve=field=>field.component?{...cms.components[field.component],...field}:field;
 const global=appearance.fields.find(field=>field.name==='heroDefaults');
 assert.ok(global);assert.deepEqual(global.fields.map(field=>field.name),['layout','surface','primaryCta','secondaryCta']);
 for(const name of ['primaryCta','secondaryCta'])assert.deepEqual(resolve(global.fields.find(field=>field.name===name)).fields.map(field=>field.name),['buttonStyle','iconName']);
 const pageHero=oslo?resolve(cms.content.find(entry=>entry.name==='homepage').fields.find(field=>field.name==='hero')):cms.components.standardPageHero;
 for(const name of ['primaryCta','secondaryCta']){
  const fields=resolve(pageHero.fields.find(field=>field.name===name)).fields;
  for(const field of ['buttonStyle','iconName'])assert.ok(fields.some(item=>item.name===field),name+'.'+field);
 }
 const layout=resolve(pageHero.fields.find(field=>field.name==='layout'));
 assert.ok(layout.options.values.some(choice=>choice.name==='default'));
});
