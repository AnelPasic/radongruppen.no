#!/usr/bin/env node
/**
 * Non-destructive customer-facing punctuation audit for native Pages CMS JSON.
 * This is a style guard, not a generator, automatic rewrite, or creativity score.
 */
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const siteRoot=fileURLToPath(new URL('../',import.meta.url));
const glyphs=new Map([
 ['–','en dash'],['—','em dash'],['‑','nonbreaking dash'],['−','Unicode minus'],
 ['…','Unicode ellipsis'],['→','Unicode arrow'],['←','Unicode arrow'],
 ['↗','Unicode arrow'],['↘','Unicode arrow'],['“','curly quote'],
 ['”','curly quote'],['‘','curly quote'],['’','curly quote'],
 ['«','guillemet'],['»','guillemet'],['×','decorative multiplication sign'],['·','middle dot'],
]);
const forbidden=/[–—‑−…→←↗↘“”‘’«»×·]/gu;
const hiddenFormatting=/[\u000B\u000C\u0085\u00AD\u200B\u2028\u2029\u2060\uFEFF]|\r(?!\n)/gu;
const customerFields=new Set([
 'title','description','heading','headline','eyebrow','subheading','support',
 'intro','body','text','summary','question','answer','label','alt',
 'placeholder','copyright','name','brandName','lead','buttonText','footerText',
]);
const skipFields=new Set([
 'href','src','url','path','id','uid','slug','_block','element',
 'iconName','kind','template','code','html','svg','style','class','classes',
 'filename','file','locale','data','schema','json','value',
]);

/** Never consider source-code, URLs, IDs or raw data formulas to be prose. */
export function scanCustomerCopy(node,context='$',isCustomerField=false){
 const failures=[];
 function walk(value,path,isText){
  if(typeof value==='string'){
   if(!isText)return;
   for(const match of value.matchAll(hiddenFormatting)){
    const cp='U+'+match[0].codePointAt(0).toString(16).toUpperCase().padStart(4,'0');
    failures.push({field:path,character:cp,reason:'hidden/nonstandard formatting'});
   }
   for(const match of value.matchAll(forbidden)){
    failures.push({field:path,character:match[0],reason:glyphs.get(match[0])||'prohibited glyph'});
   }
  } else if(Array.isArray(value)){
   value.forEach((v,i)=>walk(v,path+'['+i+']',isText));
  } else if(value && typeof value==='object'){
   for(const [key,child] of Object.entries(value)){
    if(skipFields.has(key))continue;
    walk(child,path+'.'+key,customerFields.has(key));
   }
  }
 }
 walk(node,context,isCustomerField);
 return failures;
}

export function listJsonFiles(start){
 if(!existsSync(start))return [];
 if(statSync(start).isFile())return start.endsWith('.json')?[start]:[];
 return readdirSync(start,{withFileTypes:true}).flatMap(entry=>{
  const full=join(start,entry.name);
  return entry.isDirectory()?listJsonFiles(full):entry.isFile()&&entry.name.endsWith('.json')?[full]:[];
 }).sort();
}

export function auditJsonFile(file){
 const parsed=JSON.parse(readFileSync(file,'utf8'));
 return scanCustomerCopy(parsed,relative(siteRoot,file)||file);
}

function main(){
 const args=process.argv.slice(2);
 if(args.some(arg=>arg.startsWith('--')))throw Error('Usage: node scripts/audit-copy-style.mjs [json-file ...]');
 const paths=args.length?args.map(p=>resolve(p)):[
  join(siteRoot,'src/content/pages'),
  join(siteRoot,'src/content/global-content'),
  join(siteRoot,'src/content/global-masters.json'),
  join(siteRoot,'src/content/site-chrome'),
 ];
 const files=paths.flatMap(listJsonFiles);
 if(!files.length)throw Error('Copy QA: no CMS JSON files found; check working directory');
 let total=0;
 for(const file of files){
  const failures=auditJsonFile(file);
  for(const f of failures){
   total++;
   console.error('COPY-QA '+f.field+' '+f.reason+' ('+f.character+')');
  }
 }
 if(total) {
  console.error('COPY-QA FAILED: '+total+' punctuation/formatting issues across '+files.length+' JSON files. No files were modified.');
  process.exitCode=1;
 }else{
  console.log('COPY-QA PASS: '+files.length+' JSON files, 0 prohibited punctuation/formatting marks. No files modified.');
 }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
