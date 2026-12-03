import {z} from 'astro/zod';
import {surfaceSchema} from './surface.ts';
import {headingAlignSchema} from './heading-alignment.ts';
import {cardDecorationFields,phosphorIconSchema} from './card-decoration.ts';
import {cardImageSchema} from './card-image.ts';
import {cardDescriptionDisplaySchema} from './card-description.ts';
import {buttonStyleSchema} from './section-buttons.ts';
import {projectCmsLinks as projectLinks} from './cms-link-choice.ts';

const id=z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const text=z.string().trim().min(1).max(2000);
const optionalText=z.preprocess(v=>v==null||typeof v==='string'&&!v.trim()?undefined:v,text.optional());
const optionalNumber=z.preprocess(v=>v==null||v===''?undefined:v,z.number().optional());
export const comparisonColors=['default','primary','secondary','accent','neutral','info','success','warning','error'] as const;
const color=z.preprocess(v=>v==null||v===''?undefined:v,z.enum(comparisonColors).optional());
export const comparisonPresentations=['text','number','percent','meter','stat'] as const;
export const comparisonTextClasses={
 default:'text-inherit','base-content':'text-base-content',
 primary:'text-primary','primary-content':'text-primary-content',
 secondary:'text-secondary','secondary-content':'text-secondary-content',
 accent:'text-accent','accent-content':'text-accent-content',
 neutral:'text-neutral','neutral-content':'text-neutral-content',
 info:'text-info','info-content':'text-info-content',
 success:'text-success','success-content':'text-success-content',
 warning:'text-warning','warning-content':'text-warning-content',
 error:'text-error','error-content':'text-error-content',
} as const;
const textColor=z.preprocess(v=>v==null||v===''?undefined:v,z.enum(Object.keys(comparisonTextClasses) as [keyof typeof comparisonTextClasses,...(keyof typeof comparisonTextClasses)[]]).optional());
const statFields={iconName:phosphorIconSchema,image:cardImageSchema,textColor,iconColor:textColor};
const cellSchema=z.object({optionId:id,text:optionalText,value:optionalNumber,unit:optionalText,color,...statFields}).strict();
const rowSchema=z.object({id,label:text,presentation:z.enum(comparisonPresentations),unit:optionalText,maximum:optionalNumber,showMeter:z.preprocess(v=>v==null?undefined:v,z.boolean().default(false)),color,values:z.array(cellSchema).min(2).max(6)}).strict();
const sourceHref=z.string().trim().refine(value=>{
 if(/[\u0000-\u0020\u007f\\]/.test(value))return false;
 if(value.startsWith('/'))return !value.startsWith('//');
 try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password;}catch{return false;}
},'Use a root-relative or HTTP(S) source URL');

export const dataComparisonSchema=z.object({
 options:z.array(z.preprocess(projectLinks,z.object({id,title:text,description:optionalText,headline:optionalText,...cardDecorationFields,image:cardImageSchema,descriptionDisplay:cardDescriptionDisplaySchema,surface:surfaceSchema,href:z.preprocess(v=>v==null||typeof v==='string'&&!v.trim()?undefined:v,z.string().regex(/^\/(?![\/\\])[^<>"\s]*$/).optional()),label:optionalText,buttonStyle:buttonStyleSchema}).strict())).min(2).max(6),
 rows:z.array(rowSchema).min(1).max(30),
 summary:z.array(z.object({label:text,value:z.number(),unit:optionalText,description:optionalText,color,...statFields}).strict()).max(6).default([]),
 explanation:optionalText,formula:optionalText,
 sources:z.array(z.object({label:text,href:sourceHref}).strict()).max(10).default([]),
}).strict().superRefine((data,ctx)=>{
 const optionIds=data.options.map(option=>option.id);
 if(new Set(optionIds).size!==optionIds.length)ctx.addIssue({code:'custom',path:['options'],message:'Option IDs must be unique'});
 if(new Set(data.rows.map(row=>row.id)).size!==data.rows.length)ctx.addIssue({code:'custom',path:['rows'],message:'Row IDs must be unique'});
 data.rows.forEach((row,i)=>{
  const ids=row.values.map(cell=>cell.optionId),bar=row.presentation==='meter'||row.showMeter;
  if(ids.length!==optionIds.length||new Set(ids).size!==ids.length||ids.some(key=>!optionIds.includes(key)))ctx.addIssue({code:'custom',path:['rows',i,'values'],message:'Provide exactly one value for each option ID'});
  if(row.maximum!==undefined&&row.maximum<=0)ctx.addIssue({code:'custom',path:['rows',i,'maximum'],message:'Maximum must be greater than zero'});
  if(row.presentation==='text'&&row.showMeter)ctx.addIssue({code:'custom',path:['rows',i,'showMeter'],message:'Text rows cannot display a numeric meter'});
  if(bar&&new Set(row.values.map(cell=>cell.unit??row.unit??(row.presentation==='percent'?'%':''))).size>1)ctx.addIssue({code:'custom',path:['rows',i,'values'],message:'Meter values must use a common unit'});
  row.values.forEach((cell,j)=>{
   const path=['rows',i,'values',j];
   if(row.presentation==='text'){
    if(!cell.text)ctx.addIssue({code:'custom',path:[...path,'text'],message:'Text is required for a qualitative value'});
   }else if(cell.value===undefined)ctx.addIssue({code:'custom',path:[...path,'value'],message:'A numeric value is required'});
   if(cell.value!==undefined){
    if(row.presentation==='percent'&&(cell.value<0||cell.value>100))ctx.addIssue({code:'custom',path:[...path,'value'],message:'Percentage must be between 0 and 100'});
    const maximum=row.maximum??(row.presentation==='percent'?100:undefined);
    if(bar&&(cell.value<0||maximum!==undefined&&cell.value>maximum))ctx.addIssue({code:'custom',path:[...path,'value'],message:'Meter value must be between zero and the common row maximum'});
   }
  });
 });
});
export type DataComparison=z.infer<typeof dataComparisonSchema>;
export type ComparisonRow=DataComparison['rows'][number];
export type ComparisonCell=ComparisonRow['values'][number];
export const dataComparisonSectionSchema=z.object({
 _block:z.literal('dataComparison'),id,heading:text,eyebrow:optionalText,intro:optionalText,
 surface:surfaceSchema,headingAlign:headingAlignSchema,
 visibility:z.preprocess(v=>v==null||v===''?undefined:v,z.literal('hidden').optional()),
 dataComparison:dataComparisonSchema,
}).strict().superRefine((section,ctx)=>{
 if(['hero','service-hero','main','mobile-menu','site-menu','sjekk','sporsmal','priser','resultater','regneeksempel','skjema'].includes(section.id)||/^(?:calc-|scenario-|header-|term-|package-home-)/.test(section.id))ctx.addIssue({code:'custom',path:['id'],message:'Reserved section anchor'});
});
const format=new Intl.NumberFormat('nb-NO',{maximumFractionDigits:2});
export function formatComparisonValue(row:Pick<ComparisonRow,'presentation'|'unit'>,cell:Pick<ComparisonCell,'text'|'value'|'unit'>){
 if(row.presentation==='text')return cell.text??'';
 const unit=cell.unit??row.unit??(row.presentation==='percent'?'%':'');
 return format.format(cell.value??0).replace('−','-')+(unit?' '+unit:'');
}
export function comparisonRows(data:DataComparison){
 return data.rows.map(row=>({...row,maximum:row.maximum??(row.presentation==='percent'?100:Math.max(0,...row.values.map(cell=>cell.value??0))||1),values:data.options.map(option=>row.values.find(cell=>cell.optionId===option.id)!)}));
}
export const progressColorClasses={default:'',primary:'progress-primary',secondary:'progress-secondary',accent:'progress-accent',neutral:'progress-neutral',info:'progress-info',success:'progress-success',warning:'progress-warning',error:'progress-error'} as const;
