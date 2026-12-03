import {z} from 'astro/zod';

export const cardDescriptionDisplays=['default','plus','arrow','hover'] as const;
export const cardDescriptionDisplaySchema=z.preprocess(
 value=>value==null||(typeof value==='string'&&!value.trim())?undefined:value,
 z.enum(cardDescriptionDisplays).optional(),
);
export type CardDescriptionDisplay=Exclude<z.infer<typeof cardDescriptionDisplaySchema>,undefined>;
