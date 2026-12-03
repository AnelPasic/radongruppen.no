import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import YAML from 'yaml';
import {cardDecorationSchema,cardDecoration,badgePresentation} from '../src/lib/card-decoration.ts';
import {sectionSchema,sharedContentSchema} from '../src/page-builder.ts';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('local and global cards keep badge choices through schema and serialization',()=>{
 const item={title:'Example',text:'Card text',badge:'Example',badgeClass:'badge-primary',badgeStyle:'badge-soft',badgeSize:'badge-xl'};
 const local={_block:'content',id:'qa-badge',heading:'Example',items:[item]};
 const shared={...local,uid:'123e4567-e89b-42d3-a456-426614174000',name:'Example'};
 for(const section of [sectionSchema.parse(local),sharedContentSchema.parse(shared)]){
  const parsed=JSON.parse(JSON.stringify(section)).items[0];
  assert.equal(parsed.badgeStyle,item.badgeStyle);assert.equal(parsed.badgeSize,item.badgeSize);
 }
});
test('badge color, style and size combine independently and survive projection',()=>{
 for(const badgeStyle of ['badge-outline','badge-soft','badge-dash','badge-ghost'])for(const badgeSize of ['badge-xs','badge-sm','badge-md','badge-lg','badge-xl']){
  const source={badge:'Example',badgeClass:'badge-primary',badgeStyle,badgeSize},parsed=cardDecorationSchema.parse(source);
  assert.deepEqual(cardDecoration(parsed),source);
  assert.deepEqual(badgePresentation(parsed),{color:'badge-primary',style:badgeStyle,size:badgeSize});
 }
});
test('legacy badge classes retain their appearance; explicit style can replace or clear it',()=>{
 assert.deepEqual(badgePresentation({badgeClass:'badge-outline'}),{color:undefined,style:'badge-outline',size:undefined});
 assert.deepEqual(badgePresentation({badgeClass:'badge-outline',badgeStyle:'badge-soft',badgeSize:'badge-xl'}),{color:undefined,style:'badge-soft',size:'badge-xl'});
 assert.equal(badgePresentation({badgeClass:'badge-outline',badgeStyle:'default'}).style,undefined);
 for(const value of [undefined,null,'',' ']){
  const parsed=cardDecorationSchema.parse({badgeStyle:value,badgeSize:value});
  assert.equal(parsed.badgeStyle,undefined);assert.equal(parsed.badgeSize,undefined);
 }
 for(const source of [{badgeStyle:'badge-primary'},{badgeSize:'badge-xxl'},{badgeStyle:'badge-soft hidden'},{badgeSize:'badge-xl arbitrary'}])assert.equal(cardDecorationSchema.safeParse(source).success,false);
});
test('all CMS badge editors expose separate style and size fields',()=>{
 const cms=YAML.parse(read("../.pages.yml"));
 let count=0;
 function visit(value){
  if(!value||typeof value!=='object')return;
  if(Array.isArray(value.fields)){
   const fields=value.fields;
   if(fields.some(field=>field.name==='badgeClass')){
    for(const name of ['badgeStyle','badgeSize'])assert.ok(fields.some(field=>field.name===name),'missing '+name);
    count++;
   }
  }
  for(const child of Object.values(value))if(Array.isArray(child))child.forEach(visit);else if(child&&typeof child==='object')visit(child);
 }
 visit(cms);
 assert.ok(count>0);
 assert.deepEqual(cms.components.cardBadgeSize.options.values.map(value=>value.name),['default','badge-xs','badge-sm','badge-md','badge-lg','badge-xl']);
 assert.ok(cms.components.cardBadgeStyle.options.values.some(value=>value.name==='badge-outline'));
 assert.ok(cms.components.cardBadgeStyle.options.values.some(value=>value.name==='badge-soft'));
});
