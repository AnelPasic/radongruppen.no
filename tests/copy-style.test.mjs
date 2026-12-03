import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanCustomerCopy,auditJsonFile,listJsonFiles} from '../scripts/audit-copy-style.mjs';

test('punctuation audit catches visible forbidden symbols without touching URLs, IDs or code',()=>{
 const input={seo:{title:'Butikk – flere kunder',description:'Riktige søk → flere ordre'},hero:{title:'Mer salg til «deg»',support:'Regneeksempel: 1 × 10'},sections:[{body:['Hei…'],items:[{text:'Test—test',href:'/frakt→hjem',id:'case–123'}]}],code:'const x = "→";',href:'https://foo.no/–'};
 const errors=scanCustomerCopy(input);
 assert.equal(errors.length,7);
 assert.ok(errors.some(e=>e.field.endsWith('.seo.title')));
 assert.ok(errors.some(e=>e.field.endsWith('.sections[0].items[0].text')));
 assert.equal(errors.some(e=>e.field.includes('href')||e.field.includes('code')||e.field.endsWith('.id')),false);
 assert.deepEqual(scanCustomerCopy({advanced:{headerJs:'window.note="→";\u2028',footerJs:'<img src="/pixel.gif" alt="«code»">'}}),[]);
});

test('audit reads a fixture without rewriting or flattening a memorable hook',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mws-copy-qa-'));
 try{
  const path=join(dir,'sample.json');
  const phrase='Byrået feirer 5 000 klikk. Hvorfor er telefonen stille?';
  const data=JSON.stringify({hero:{title:phrase},sections:[{body:['Kjøp - få mer igjen']}]} )+'\n';
  writeFileSync(path,data);
  assert.deepEqual(auditJsonFile(path),[]);
  assert.equal(readFileSync(path,'utf8'),data);
  assert.deepEqual(listJsonFiles(dir),[path]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('strict punctuation applies to ordinary prose but not technical fields',()=>{
 assert.deepEqual(scanCustomerCopy({label:'Regneeksempel: 1 -> 10',src:'/images/quote–a.svg',html:'<svg>→</svg>'}),[]);
});


test('hidden/nonstandard line separators and zero-width formatting fail, normal LF/CRLF and technical fields remain valid',()=>{
 const normal={body:['Avsnitt.\n\n- Punkt\r\n- Neste punkt'],href:'/example\u200b',code:'const s="\u2028"'};
 assert.deepEqual(scanCustomerCopy(normal),[]);
 for(const char of ['\u000b','\u000c','\u0085','\u00ad','\u200b','\u2028','\u2029','\u2060','\ufeff','\r']){
  const result=scanCustomerCopy({sections:[{body:['Ord'+char+'ord']}]});
  assert.equal(result.length,1);
  assert.equal(result[0].field,'$.sections[0].body[0]');
  assert.equal(result[0].character,'U+'+char.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'));
 }
});
