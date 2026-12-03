import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import YAML from 'yaml';
import {sectionSchema,sharedContentSchema,builderPageSchema} from '../src/page-builder.ts';
import {composeSiteChrome} from '../src/lib/site-chrome-content.ts';
import {sectionDefaultsAt} from '../src/lib/section-appearance.ts';
import {actionClasses,buttonChoice} from '../src/lib/section-buttons.ts';
import {resolveHeadingAlignment} from '../src/lib/heading-alignment.ts';
import {resolveSectionSurface,surfaceClasses} from '../src/lib/surface.ts';
const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const semantic=["base-100","base-200","base-300","primary","secondary","accent","neutral","info","success","warning","error"];
const legacy=["base","soft","mint","lavender","dark"];
test('shared Pages CMS picker accepts semantic daisyUI backgrounds and legacy values',()=>{
 const yml=YAML.parseDocument(read('.pages.yml'),{uniqueKeys:true});assert.equal(yml.errors.length,0);
 const c=yml.toJS();const surface=c.components.richSurface;
 const values=surface.options.values.map(x=>x.name);
 assert.deepEqual(surface.options.values.slice(1),semantic.map(name=>({name,label:`${name} ${name.startsWith('base-')?'base-content':name+'-content'}` })));
 assert.deepEqual(values,['default',...semantic]);
 const a=c.components.builderRichLocal.fields.find(x=>x.name==='surface'),b=c.components.richItems.fields.find(x=>x.name==='surface');
 assert.equal(a.component,'richSurface');assert.equal(b.component,'richSurface');
 for(const name of values){
  const card={title:'Tittel',text:'Tekst',surface:name};
  const section={_block:'content',id:'section-one',heading:'Innhold',surface:name,items:[card]};
  const shared={...section,uid:'4118f3ce-9df1-4c62-90bc-11c41cedfc48',name:'Innhold'};
  assert.equal(sectionSchema.parse(section).surface,name);
  assert.equal(sharedContentSchema.parse(shared).items[0].surface,name);
  const tokens=surfaceClasses(name);
  if(name==='default')assert.equal(tokens,'','Standard must inherit without painting any background');
  else {assert.match(tokens,/\bbg-/);assert.match(tokens,/\btext-/);}
 }
 for(const bad of [...legacy,'mint-green','#fff','base-500'])assert.equal(sectionSchema.safeParse({_block:'content',id:'test',heading:'Test',surface:bad}).success,false,bad);
 assert.equal(surfaceClasses('secondary'),'bg-secondary text-secondary-content');
 for(const path of ['src/content/global-content/felles-eksempel.json','src/content/pages/tjeneste.json']){
  const contents=JSON.parse(read(path));
  const json=JSON.stringify(contents);
  assert.doesNotMatch(json,/"surface":"(?:base|soft|mint|lavender|dark)"/);
  const input=path.includes('felles')?sharedContentSchema.safeParse(contents):builderPageSchema.safeParse(contents);
  assert.ok(input.success,path+': '+(input.success?'':JSON.stringify(input.error.issues)));
 }
 const content=read('src/components/RichContentSection.astro');
 assert.doesNotMatch(content,/data-surface="(?:soft|mint|lavender|dark)"/);
 assert.match(read('src/components/OsloHomeSection.astro'),/resolveSectionSurface\(section.surface/,'Default section surface is resolved by the shared helper');
});
test('optional CMS chrome and Hero surfaces reach the validated renderer data',()=>{
 const cms=YAML.parse(read('.pages.yml'));
 const {items}=cms.content.find(entry=>entry.name==='globalUi');
 const headerFields=items.find(entry=>entry.name==='siteHeader').fields.find(field=>field.name==='headerOptions').fields;
 const footerFields=items.find(entry=>entry.path==='src/content/site-chrome/footer.json').fields.find(field=>field.name==='footer').fields;
 for(const fields of [headerFields,footerFields,cms.components.standardPageHero.fields])
  assert.equal(fields.find(field=>field.name==='surface')?.component,'richSurface');

 const header=JSON.parse(read('src/content/site-chrome/header.json'));
 const footer=JSON.parse(read('src/content/site-chrome/footer.json'));
 const appearance=JSON.parse(read('src/content/site-chrome/appearance.json'));
 const editedHeader={...header,headerOptions:{...header.headerOptions,surface:'primary'}};
 const editedFooter={...footer,footer:{...footer.footer,surface:'info'}};
 const chrome=composeSiteChrome(editedHeader,editedFooter,appearance);
 assert.equal(chrome.headerOptions.surface,'primary');
 assert.equal(chrome.footer.surface,'info');
 assert.equal(composeSiteChrome(header,footer,appearance).footer.surface,undefined);
 assert.throws(()=>composeSiteChrome(header,{...footer,footer:{...footer.footer,surface:'#fff'}},appearance));

 const home=JSON.parse(read('src/content/pages/home.json'));
 assert.equal(builderPageSchema.parse({...home,hero:{...home.hero,surface:'accent'}}).hero.surface,'accent');
 assert.equal(builderPageSchema.parse(home).hero.surface,undefined);
});

test('Appearance groups five section slots and resolves saved and legacy settings',()=>{
 const cms=YAML.parse(read('.pages.yml'));
 const editor=cms.content.find(x=>x.name==='globalUi').items.find(x=>x.name==='siteAppearance');
 const field=editor.fields.find(x=>x.name==='sectionDefaults');
 assert.equal(field.label,'Standardfarge - Justering og Knapper');
 assert.deepEqual(field.fields.map(x=>x.name),['first','second','third','fourth','fifth']);
 assert.ok(field.fields.every(x=>x.component==='sectionPositionAppearance'));
 assert.deepEqual(cms.components.sectionPositionAppearance.fields.map(x=>x.name),['surface','headingAlign','buttonStyle','boxButtonStyle']);
 const header=JSON.parse(read('src/content/site-chrome/header.json'));
 const footer=JSON.parse(read('src/content/site-chrome/footer.json'));
 const appearance=JSON.parse(read('src/content/site-chrome/appearance.json'));
 const chrome=composeSiteChrome(header,footer,{
  ...appearance,sectionSurfaceDefaults:{second:'info'},sectionAlignmentDefaults:{second:'left'},
  sectionDefaults:{second:{buttonStyle:'btn-primary',boxButtonStyle:'btn-outline'},fifth:{surface:'default',headingAlign:'center'}},
 });
 const defaults=sectionDefaultsAt(chrome,1);
 assert.equal(resolveSectionSurface('default',defaults.surface),'info');
 assert.equal(resolveSectionSurface('primary',defaults.surface),'primary');
 assert.equal(resolveSectionSurface('default',defaults.surface,true),undefined);
 assert.equal(resolveHeadingAlignment('default',defaults.headingAlign),'left');
 assert.equal(resolveHeadingAlignment('center',defaults.headingAlign),'center');
 assert.equal(actionClasses(buttonChoice('default',defaults.buttonStyle)),'btn btn-primary');
 assert.equal(buttonChoice('link',defaults.boxButtonStyle),'link');
 assert.equal(sectionDefaultsAt(chrome,5),undefined);
 assert.throws(()=>composeSiteChrome(header,footer,{...appearance,sectionDefaults:{second:{buttonStyle:'custom'}}}));
 const section=sectionSchema.parse({_block:'content',id:'demo',heading:'Demo',buttonStyle:'btn-soft',items:[{title:'Boks',text:'Tekst',buttonStyle:'btn-info'}]});
 assert.equal(section.buttonStyle,'btn-soft');
 assert.equal(section.items[0].buttonStyle,'btn-info');
});

test('full-bleed ordinary sections own one constrained shell',()=>{
 const view=read('src/components/PageView.astro');
 const section=read('src/components/OsloHomeSection.astro');
 const article=read('src/components/OsloContentSection.astro');
 assert.doesNotMatch(view,/<div class="(?:mws-main-shell|shell)"/);
 for(const source of [section,article]){
  assert.ok(source.indexOf('<div class="shell">')>source.indexOf('<section id='));
  assert.match(source,/class:list=\{\['body-copy',[^\n]+?\]\} data-content-layout=/);
 }
 assert.ok(read('src/components/PageSections.astro').includes('<PageList id={item.section.id} heading={item.section.heading}'));
 assert.ok(read('src/components/Faq.astro').includes('<div class="shell faq-grid">'));
});
