import {z} from 'astro/zod';
import {surfaceSchema, type Surface} from './surface.ts';
import {phosphorIconSchema} from './card-decoration.ts';
import {buttonChoice, buttonStyleSchema} from './section-buttons.ts';

export const heroLayoutChoices=['default','split-right','split-left','centered','centered-none'] as const;
export const heroLayoutChoiceSchema=z.preprocess(value=>value==null||value===''?undefined:value,z.enum(heroLayoutChoices).default('default'));
export const heroActionAppearanceFields={buttonStyle:buttonStyleSchema,iconName:phosphorIconSchema};
/** Pages CMS may retain an empty optional action object when its fields are cleared. */
export function optionalHeroActionSchema<T>(action:z.ZodType<T>){
 const blank=z.preprocess(value=>value==null||typeof value==='string'&&!value.trim()?undefined:value,z.undefined());
 const empty=z.object({label:blank,href:blank,...heroActionAppearanceFields}).strict().transform(()=>undefined);
 return z.preprocess(value=>value===null?undefined:value,z.union([action,empty]).optional());
}
const actionAppearance=z.object(heroActionAppearanceFields).strict();
export const heroDefaultsSchema=z.object({
 layout:heroLayoutChoiceSchema.optional(),surface:surfaceSchema.optional(),
 primaryCta:actionAppearance.optional(),secondaryCta:actionAppearance.optional(),
}).strict();
export type HeroDefaults=z.infer<typeof heroDefaultsSchema>;
type ActionAppearance=z.infer<typeof actionAppearance>;
type Action=ActionAppearance & {label:string;href:string};
type HeroAppearance={
 layout?:z.infer<typeof heroLayoutChoiceSchema>;surface?:Surface;
 primaryCta?:Action;secondaryCta?:Action;
};

/** Resolve presentation only. Missing actions stay missing; saved copy/media are never mutated. */
export function resolveHeroDefaults<T extends HeroAppearance>(hero:T,defaults:HeroDefaults={}){
 const action=(local:Action|undefined,fallback?:ActionAppearance)=>{
  if(!local)return undefined;
  const buttonStyle=buttonChoice(local.buttonStyle,fallback?.buttonStyle);
  const iconName=local.iconName||fallback?.iconName;
  return {...local,...(buttonStyle?{buttonStyle}:{}),...(iconName?{iconName}:{})};
 };
 const layout=hero.layout&&hero.layout!=='default'?hero.layout:
  defaults.layout&&defaults.layout!=='default'?defaults.layout:'split-right';
 const surface=hero.surface&&hero.surface!=='default'?hero.surface:
  defaults.surface&&defaults.surface!=='default'?defaults.surface:hero.surface;
 return {...hero,layout,surface,primaryCta:action(hero.primaryCta,defaults.primaryCta),secondaryCta:action(hero.secondaryCta,defaults.secondaryCta)};
}
