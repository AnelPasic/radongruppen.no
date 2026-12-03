import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import YAML from 'yaml';
import {dataComparisonSchema} from '../src/lib/data-comparison.ts';
import demo from '../src/design-system/data-comparison.json' with {type:'json'};
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('comparison alternatives retain the standard card controls through save/reopen',()=>{
 const source=structuredClone(demo.dataComparison);
 Object.assign(source.options[0],{headline:'Stor overskrift',iconName:'coins',badge:'Eksempel',badgeClass:'badge-primary',badgeStyle:'badge-outline',badgeSize:'badge-lg',surface:'base-200',description:'Beskrivelse',descriptionDisplay:'arrow',href:'/om/',label:'Les mer',buttonStyle:'btn-secondary',image:[{src:'/images/cards/example.svg',alt:'Eksempel',positionX:35,positionY:60}]});
 const parsed=dataComparisonSchema.parse(source),saved=dataComparisonSchema.parse(JSON.parse(JSON.stringify(parsed)));
 assert.deepEqual(saved,parsed);
 for(const field of ['headline','iconName','badge','badgeClass','badgeStyle','badgeSize','surface','description','descriptionDisplay','href','label','buttonStyle'])assert.equal(saved.options[0][field],source.options[0][field]);
 assert.equal(saved.options[0].image.src,'/images/cards/example.svg');
 const selected=structuredClone(source);selected.options[0].suggestedHref='/priser/';assert.equal(dataComparisonSchema.parse(selected).options[0].href,'/priser/');
 selected.options[0].image=[];assert.equal(dataComparisonSchema.parse(selected).options[0].image,undefined);
 for(const invalid of [{iconName:'unknown-icon'},{surface:'red-500'},{badgeSize:'badge-xxl'},{href:'//evil.invalid/'},{image:[{src:'/images/a.svg',alt:''}]}]){const bad=structuredClone(source);Object.assign(bad.options[0],invalid);assert.equal(dataComparisonSchema.safeParse(bad).success,false);}
});
test('CMS alternatives reuse card field components and render the shared ContentCard',()=>{
 const cms=YAML.parse(read('../.pages.yml'));
 const fields=cms.components.dataComparisonSection.fields.find(field=>field.name==='dataComparison').fields.find(field=>field.name==='options').fields;
 for(const[name,component]of Object.entries({image:'cardImage',iconName:'cardIconName',badge:'cardBadgeText',badgeClass:'cardBadgeClass',badgeStyle:'cardBadgeStyle',badgeSize:'cardBadgeSize',descriptionDisplay:'cardDescriptionDisplay',buttonStyle:'sectionButtonChoice'}))assert.equal(fields.find(field=>field.name===name)?.component,component,name);
 const source=read('../src/components/DataComparison.astro');assert.match(source,/<ContentCard/);assert.doesNotMatch(source,/<article/);
 const card=read('../src/components/ContentCard.astro');assert.match(card,/<slot\s*\/>/);
 const value=read('../src/components/DataComparisonValue.astro');assert.match(value,/<progress/);assert.match(value,/value=\{cell.value\}/);assert.match(value,/max=\{row.maximum\}/);assert.match(value,/role="meter"/);assert.match(value,/aria-hidden="true"/);assert.doesNotMatch(value,/width:fill|bg-current/);
});
