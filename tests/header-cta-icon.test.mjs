import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import YAML from 'yaml';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const header=JSON.parse(read('../src/content/site-chrome/header.json'));
import {composeSiteChrome} from '../src/lib/site-chrome-content.ts';
const cms=YAML.parse(read('../.pages.yml'));
const entry=cms.content.flatMap(item=>item.items??[item]).find(item=>item.name==='siteHeader');
const key='primaryCta';
const footer=JSON.parse(read('../src/content/site-chrome/footer.json'));
const appearance=JSON.parse(read('../src/content/site-chrome/appearance.json'));
const parse=cta=>composeSiteChrome({...header,primaryCta:cta},footer,appearance).primaryCta;
const save=form=>JSON.parse(JSON.stringify(form));

test('Header CTA supports validated Phosphor names and preserves its current fallback',()=>{
 const original=header[key],before=JSON.stringify(header);
 assert.equal(parse({...original,iconName:'chart-bar'}).iconName,'chart-bar');
 for(const iconName of [undefined,'','  '])assert.equal(parse({...original,iconName}).iconName,undefined);
 for(const iconName of ['unknown-icon-name','../chart-bar','chart-bar.svg'])assert.throws(()=>parse({...original,iconName}));
 assert.equal(JSON.stringify(header),before);
});
test('Header editor exposes the same icon input as Cards; saving keeps links and styling',()=>{
 assert.ok(entry,'header editor');
 const cta=entry.fields.find(field=>field.name===key);
 const icon=cta.fields.find(field=>field.name==='iconName');
 assert.ok(icon);assert.equal(icon.component,'cardIconName');assert.notEqual(icon.required,true);
 const form=structuredClone(header);form[key].iconName='chart-bar';
 const saved=save(form);assert.equal(saved[key].iconName,'chart-bar');assert.equal(parse(saved[key]).iconName,'chart-bar');
 assert.equal(saved[key].label,header[key].label);assert.equal(saved[key].href,header[key].href);assert.equal(saved[key].variant,header[key].variant);

 form[key].iconName='';
 const cleared=save(form);assert.equal(parse(cleared[key]).iconName,undefined);
});
