import { z } from 'astro/zod';
import { isPhosphorIconName } from './phosphor-icon-names.ts';

export const badgeClasses = [
  'badge', 'badge-primary', 'badge-secondary', 'badge-accent', 'badge-neutral',
  'badge-info', 'badge-success', 'badge-warning', 'badge-error',
  'badge-outline', 'badge-soft', 'badge-dash', 'badge-ghost',
] as const;
export type BadgeClass = (typeof badgeClasses)[number];
const badgeStyleValues=['badge-outline','badge-soft','badge-dash','badge-ghost'] as const;
export const badgeStyles=['default',...badgeStyleValues] as const;
export const badgeSizes=['default','badge-xs','badge-sm','badge-md','badge-lg','badge-xl'] as const;

const optionalText = (value: unknown) =>
  value == null || (typeof value === 'string' && !value.trim()) ? undefined : value;
export const phosphorIconSchema = z.preprocess(optionalText,
  z.string().trim().refine(isPhosphorIconName, 'Ukjent Phosphor-ikon. Bruk navnet fra Phosphor Regular.').optional());
export const cardDecorationFields = {
  iconName: phosphorIconSchema,
  badge: z.preprocess(optionalText, z.string().trim().optional()),
  badgeClass: z.preprocess(optionalText, z.enum(badgeClasses).optional()),
  badgeStyle: z.preprocess(optionalText, z.enum(badgeStyles).optional()),
  badgeSize: z.preprocess(optionalText, z.enum(badgeSizes).optional()),
};
export const cardDecorationSchema = z.object(cardDecorationFields);
export type CardDecoration = z.infer<typeof cardDecorationSchema>;

/** Separate new choices while preserving previously saved single-class badges. */
export function badgePresentation(value:Pick<CardDecoration,'badgeClass'|'badgeStyle'|'badgeSize'>){
  const legacyStyle=badgeStyleValues.find(style=>style===value.badgeClass);
  const color=value.badgeClass&&value.badgeClass!=='badge'&&!legacyStyle?value.badgeClass:undefined;
  const style=value.badgeStyle==='default'?undefined:value.badgeStyle??legacyStyle;
  const size=value.badgeSize==='default'?undefined:value.badgeSize;
  return {color,style,size};
}

export function cardDecoration(value: CardDecoration): CardDecoration {
  return {
    ...(value.iconName ? {iconName:value.iconName} : {}),
    ...(value.badge ? {badge:value.badge} : {}),
    ...(value.badgeClass ? {badgeClass:value.badgeClass} : {}),
    ...(value.badgeStyle ? {badgeStyle:value.badgeStyle} : {}),
    ...(value.badgeSize ? {badgeSize:value.badgeSize} : {}),
  };
}
