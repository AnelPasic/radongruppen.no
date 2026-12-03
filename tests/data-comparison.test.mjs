import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dataComparisonSchema,comparisonRows,formatComparisonValue,dataComparisonSectionSchema} from '../src/lib/data-comparison.ts';
import demo from '../src/design-system/data-comparison.json' with {type:'json'};

test('illustration preserves its matrix and uses a common scale for results',()=>{
 const parsed=dataComparisonSchema.parse(demo.dataComparison);
 const rows=comparisonRows(parsed);
 assert.equal(parsed.options.length,3);
 assert.deepEqual(rows.at(-1).values.map(cell=>cell.value),[5,20,36]);
 assert.equal(rows.at(-1).maximum,36);
 assert.equal(rows.find(row=>row.id==='difficulty').maximum,10);
 assert.equal(formatComparisonValue(rows[1],rows[1].values[0]),'5 %');
 assert.match(formatComparisonValue(rows[0],rows[0].values[0]),/^10\s000$/);
 assert.equal(formatComparisonValue({presentation:'text'},{text:'Inkludert'}),'Inkludert');
 assert.equal(dataComparisonSectionSchema.parse(demo)._block,'dataComparison');
});

test('validates identities, complete matrices, numeric ranges and safe source links',()=>{
 const alter=fn=>{const copy=structuredClone(demo.dataComparison);fn(copy);return dataComparisonSchema.safeParse(copy).success;};
 for(const mutate of [
  d=>d.options.push(d.options[0]),
  d=>d.rows.push(d.rows[0]),
  d=>d.rows[0].values.pop(),
  d=>d.rows[0].values[0].optionId='unknown',
  d=>d.rows[0].values[1].optionId=d.rows[0].values[0].optionId,
  d=>d.rows[0].values[0].value='10000',
  d=>d.rows[1].values[0].value=101,
  d=>d.rows[3].maximum=0,
  d=>d.rows[3].values[0].value=11,
  d=>d.rows[3].values[0].value=-1,
  d=>d.rows[3].values[0].unit='km',
  d=>d.rows[0].values[0].value=Infinity,
  d=>d.sources=[{label:'Unsafe',href:'javascript:alert(1)'}],
  d=>d.rows[0].color='red-500',
 ])assert.equal(alter(mutate),false);
});

test('stable option IDs allow reorder; zero and negative ordinary numbers remain readable',()=>{
 const source=structuredClone(demo.dataComparison);source.options.reverse();
 const parsed=dataComparisonSchema.parse(source);
 assert.deepEqual(comparisonRows(parsed).at(-1).values.map(cell=>cell.value),[36,20,5]);
 const row={id:'zero',label:'Null',presentation:'meter',values:source.options.map(option=>({optionId:option.id,value:0}))};
 assert.equal(comparisonRows(dataComparisonSchema.parse({...source,rows:[row]}))[0].maximum,1);
 row.values.forEach((cell,i)=>cell.value=(i+1)/10);
 assert.equal(comparisonRows(dataComparisonSchema.parse({...source,rows:[row]}))[0].maximum,0.3);
 assert.equal(formatComparisonValue({presentation:'number',unit:'kr'},{value:-1}),'-1 kr');
});

test('CMS serialization retains qualitative cells, numeric values and optional metadata',()=>{
 const source=structuredClone(demo);source.dataComparison.rows.push({id:'support',label:'Oppfølging',presentation:'text',values:source.dataComparison.options.map(option=>({optionId:option.id,text:'Tilgjengelig',value:null,color:''}))});
 source.dataComparison.options[0].description='';
 const first=dataComparisonSectionSchema.parse(source);
 assert.deepEqual(JSON.parse(JSON.stringify(dataComparisonSectionSchema.parse(JSON.parse(JSON.stringify(first))))),JSON.parse(JSON.stringify(first)));
 const component=readFileSync(new URL('../src/components/DataComparison.astro',import.meta.url),'utf8');
 const cell=readFileSync(new URL('../src/components/DataComparisonValue.astro',import.meta.url),'utf8');
 assert.match(component,/grid-rows-subgrid/);
 assert.match(component,/<ComparisonStat/);
 assert.match(readFileSync(new URL('../src/components/ComparisonStat.astro',import.meta.url),'utf8'),/stat-value/);
 assert.match(cell,/role="meter"/);assert.match(cell,/<progress/);assert.doesNotMatch(cell,/role="progressbar"/);
});

test('stat presentation validates theme colors, icon names and removable image metadata',()=>{
 for(const target of ['summary','cell']){
  const source=structuredClone(demo.dataComparison);
  const stat=target==='summary'?source.summary[0]:source.rows[0].values[0];
  Object.assign(stat,{iconName:'chart-line',textColor:'primary-content',iconColor:'secondary',image:[{src:'/images/cards/stat.svg',alt:'Illustrasjon'}]});
  assert.equal(dataComparisonSchema.safeParse(source).success,true);
  for(const invalid of [{iconName:'../unsafe'},{textColor:'red-500'},{iconColor:'red-500'},{image:[{src:'https://example.com/image.png',alt:'Eksempel'}]},{image:[{src:'/images/cards/stat.svg',alt:''}]}]){
   const original=structuredClone(stat);Object.assign(stat,invalid);
   assert.equal(dataComparisonSchema.safeParse(source).success,false);
   Object.keys(stat).forEach(key=>delete stat[key]);Object.assign(stat,original);
  }
  Object.assign(stat,{image:[],iconName:'',textColor:'',iconColor:''});
  const parsed=dataComparisonSchema.parse(source),cleared=target==='summary'?parsed.summary[0]:parsed.rows[0].values[0];
  for(const key of ['image','iconName','textColor','iconColor'])assert.equal(cleared[key],undefined);
 }
});
