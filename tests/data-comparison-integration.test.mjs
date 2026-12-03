import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import YAML from 'yaml';
import {dataComparisonSectionSchema} from '../src/lib/data-comparison.ts';
import demo from '../src/design-system/data-comparison.json' with {type:'json'};
import {builderPageSchema,resolveSections} from '../src/page-builder.ts';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const cms=YAML.parse(read('../.pages.yml'));
test('CMS fields can save/reopen every authored comparison field without duplicating labels',()=>{
 const field=cms.components.dataComparisonSection;
 const payload=field.fields.find(field=>field.name==='dataComparison');
 const project=(fields,value)=>Object.fromEntries(fields.filter(field=>value[field.name]!==undefined).map(field=>[field.name,field.fields?(Array.isArray(value[field.name])?value[field.name].map(v=>project(field.fields,v)):project(field.fields,value[field.name])):value[field.name]]));
 const authored=structuredClone(demo);authored.intro='En introduksjon med æ, ø og å.';authored.dataComparison.options[0].description='Valgfri beskrivelse';authored.dataComparison.sources=[{label:'Dokumentasjon',href:'https://example.com/kilde'}];
 const statFields={iconName:'chart-line',textColor:'primary',iconColor:'secondary',image:[{src:'/images/cards/stat.svg',alt:'Illustrasjon av et nøkkeltall',positionX:25,positionY:70}]};
 Object.assign(authored.dataComparison.summary[0],statFields);
 Object.assign(authored.dataComparison.rows[0].values[0],statFields);
 const values=payload.fields.find(field=>field.name==='rows').fields.find(field=>field.name==='values');
 assert.equal(values.fields.some(field=>field.name==='label'),false);
 const dir=mkdtempSync(join(tmpdir(),'mws-comparison-roundtrip-'));
 try{
  const serialized={_block:'dataComparison',...project(field.fields,authored)};
  writeFileSync(join(dir,'page.json'),JSON.stringify({sections:[serialized]}));
  const reopened=JSON.parse(readFileSync(join(dir,'page.json'),'utf8')).sections[0];
  assert.deepEqual(dataComparisonSectionSchema.parse(reopened),dataComparisonSectionSchema.parse(authored));
 }finally{rmSync(dir,{recursive:true,force:true});}
 let lists=0;const visited=new Set();
 function visit(value){if(!value||typeof value!=='object'||visited.has(value))return;visited.add(value);
  if(value.blockKey==='_block'&&value.blocks?.some(block=>block.name==='pageList')){assert.ok(value.blocks.some(block=>block.name==='dataComparison'));lists++;}
  for(const child of Object.values(value))if(Array.isArray(child))child.forEach(visit);else visit(child);
 }visit(cms);assert.ok(lists>0);
});

test('all page families resolve comparison data, including visibility and duplicate anchors',()=>{
 const source=JSON.parse(read('../src/content/pages/tjeneste.json'));
 for(const kind of ['home','service','article','utility','index']){
  const page=builderPageSchema.parse({...source,kind,slug:kind==='home'?'home':source.slug,sections:[structuredClone(demo)],faq:[]});
  const rendered=resolveSections(page,{},[]);
  assert.equal(rendered[0].type,'dataComparison');
  assert.deepEqual(rendered[0].section.dataComparison,dataComparisonSectionSchema.parse(demo).dataComparison);
  const hidden={...page,sections:[{...page.sections[0],visibility:'hidden'}]};
  assert.equal(resolveSections(hidden,{},[]).length,0);
 }
 assert.equal(builderPageSchema.safeParse({...source,sections:[demo,demo]}).success,false);
});
