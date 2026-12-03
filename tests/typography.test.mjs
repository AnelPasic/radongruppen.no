import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import YAML from 'yaml';
import {parseTypographyVariables,typographySchema,typographyVariables,typographyOverridesCss} from '../src/lib/site-chrome-typography.ts';
import {composeSiteChrome} from '../src/lib/site-chrome-content.ts';
import {themeOverridesCss} from '../src/lib/site-chrome-theme.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const appearance=JSON.parse(read('src/content/site-chrome/appearance.json'));

test('advanced CSS accepts DaisyUI button padding and applies it to buttons in both themes',()=>{
 const input='--text-6xl: 3rem; --btn-p: 1.25rem;';
 assert.deepEqual(parseTypographyVariables(':root { '+input+' }'),parseTypographyVariables(input));
 assert.equal(typographySchema.safeParse({cssVariables:input}).success,true);
 const css=typographyOverridesCss(appearance.themes,typographySchema.parse({cssVariables:input}));
 for(const name of ['optimalisering','sunset']){
  assert.ok(css.includes('html[data-theme="'+name+'"] .btn{--btn-p:1.25rem;}'));
  assert.ok(css.includes('html[data-theme="'+name+'"]{--text-6xl:3rem;}'));
 }
 for(const value of ['-1rem','1rem 2rem','url(https://invalid.example/a)','var(--other)','1.25rem !important'])
  assert.equal(typographySchema.safeParse({cssVariables:'--btn-p: '+value+';'}).success,false,value);
 assert.equal(typographySchema.safeParse({cssVariables:'--btn-bg: red;'}).success,false);
});
const header=JSON.parse(read('src/content/site-chrome/header.json'));
const footer=JSON.parse(read('src/content/site-chrome/footer.json'));

test('canonical palette roles are preserved but never leak into edited CMS themes',()=>{
 const canonical=themeOverridesCss(appearance.themes).split('\n');
 assert.match(canonical[0],/--color-focus:oklch\(0\.57093736/);
 assert.match(canonical[1],/--color-focus:oklch\(82% 0\.12 64\)/);
 assert.match(canonical[1],/:root:has\(input\.theme-controller\[value="sunset"\]:checked\)/);
 for(const [index,mode] of ['light','dark'].entries()){
  const edited=structuredClone(appearance.themes);
  edited[mode+'Css']=edited[mode+'Css'].replace(/--color-primary\s*:[^;]+;/,'--color-primary: #336699;');
  const css=themeOverridesCss(edited).split('\n')[index];
  assert.match(css,/--color-primary:#336699;/);
  assert.match(css,/--color-focus:var\(--color-primary\);/,'An edited palette must use the semantic fallback, even if its theme name is unchanged');
 }
});

test('Starter exports both typography fields and keeps the Oslo default fonts',()=>{
 const global=read('src/styles/global.css');
 const base=read('src/components/BaseLayout.astro');
 assert.ok(!('typography' in appearance));
 assert.match(base, /@fontsource-variable\/instrument-sans/);
 assert.match(base, /@fontsource-variable\/figtree/);
 assert.match(global, /--font-heading: 'Instrument Sans Variable'/);
 assert.match(global, /--font-body: 'Figtree Variable'/);
 const cms=YAML.parse(read('.pages.yml'));
 const appearanceEditor=cms.content.find(x=>x.name==='globalUi').items.find(x=>x.name==='siteAppearance');
 const fields=appearanceEditor.fields.find(x=>x.name==='typography').fields;
 assert.deepEqual(fields.map(x=>x.name),['fontFamily','cssVariables']);
 for (const family of ['current','instrument','figtree','montserrat','hanken-grotesk','outfit-figtree','system','serif','mono'])
  assert.ok(fields[0].options.values.some(option=>option.name===family),family);
 for (const family of ['montserrat','hanken-grotesk','outfit']) assert.ok(base.includes('@fontsource-variable/'+family),family);
 const selection=typographySchema.parse({fontFamily:'serif'});
 assert.deepEqual(typographyVariables(selection),{
  '--font-sans':'Georgia, serif','--font-heading':'Georgia, serif','--font-body':'Georgia, serif'
 });
 const outfit=typographyVariables(typographySchema.parse({fontFamily:'outfit-figtree',cssVariables:'--text-6xl:3rem;'}));
 assert.equal(outfit['--font-heading'],"'Outfit Variable', sans-serif");
 assert.equal(outfit['--font-body'],"'Figtree Variable', sans-serif");
 assert.equal(outfit['--font-sans'],outfit['--font-body']);
 assert.equal(outfit['--text-6xl'],'3rem');
 assert.equal(typographyVariables(typographySchema.parse({scale:'compact'}))['--text-5xl'],'clamp(1.625rem, 4.1vw, 3rem)');
 assert.deepEqual(parseTypographyVariables(':root { --text-6xl: 3rem; }'),{'--text-6xl':'3rem'});
 for(const bad of [{fontFamily:'custom'},{cssVariables:'--text-6xl:3rem; body {display:none}'},
  {cssVariables:'@import "https://invalid.example/font.css";'},{cssVariables:'--font-heading:"External", sans-serif;'}])
  assert.equal(typographySchema.safeParse(bad).success,false,JSON.stringify(bad));
});

test('optional customer font overrides apply to both actual CMS theme names without changing geometry',()=>{
 const chrome=composeSiteChrome(header,footer,{...appearance,typography:{fontFamily:'serif'}});
 const css=typographyOverridesCss(chrome.themes,chrome.typography);
 assert.match(css, /html\[data-theme="optimalisering"\]/);
 assert.match(css, /html\[data-theme="sunset"\]/);
 assert.match(css, /--font-heading:Georgia, serif;/);
 assert.match(css, /--font-body:Georgia, serif;/);
 assert.doesNotMatch(css,/--text-|--leading-|--tracking-|--color-|--radius-|--font-weight-|url\(/);
 assert.equal(typographyOverridesCss(chrome.themes),'');
});

test('Oslo type scale is loaded once and CSS layout comes from real source files',()=>{
 const global=read('src/styles/global.css');
 const shared=read('src/styles/shared.css');
 const typography=read('src/styles/typography.css');
 const hero=read('src/components/Hero.astro');
 const faq=read('src/components/Faq.astro');
 assert.match(global,/--text-6xl: clamp\(1\.75rem, 4\.5vw, 3\.25rem\)/);
 assert.match(global,/@import "\.\/shared\.css" layer\(composition\);/);
 assert.match(global,/@import "\.\/daisyui-overrides\.css";/);
 assert.ok(typography.includes('--type-display:'));
 assert.ok(shared.includes('.shell'));
 assert.ok(hero.includes("const Heading=demo?'h2':'h1'"));
 assert.match(faq,/class="collapse collapse-plus(?:\s|"\b)/);
 assert.doesNotMatch(global,/site-chrome\.css|page-list-foundation\.css|oslo-primitives\.css/);
});
