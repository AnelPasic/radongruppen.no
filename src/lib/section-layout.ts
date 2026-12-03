/** Layout utilities belong on the component that renders the element. */
export type SectionLayout = 'standard' | 'landing' | 'service';
export const landingSectionSpacing = 'section-space py-[104px] [@media(650px<width<=1100px)]:py-20 [@media(max-width:650px)]:py-14';
export const sectionSpacing = (layout: SectionLayout) => layout === 'standard' ? 'section-space' : landingSectionSpacing;
export const landingItems = 'gap-12 mt-12';
export const serviceItems = 'gap-8 [@media(width>650px)]:gap-12 mt-12';
export const sectionItems = (layout: SectionLayout) => layout === 'service' ? serviceItems : layout === 'landing' ? landingItems : '';
