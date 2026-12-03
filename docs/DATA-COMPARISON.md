# DataComparison

A CMS-authored comparison of 2–6 alternatives, with one shared definition per row. This is a data display, not a calculator or a pricing/proof authority. No SEO-specific fields or new dependencies are required.

## Editing

Add **DataComparison** to a page's ordered section list. Set a unique section anchor, heading and optional eyebrow/introduction. Use the existing section surface and heading alignment controls. Leave visibility empty to publish; choose Hidden to retain the source without rendering it.

1. Add 2–6 options. Each has a stable, unique `id`, title and optional description. The list length determines the desktop column count. Each option exposes the ordinary Card controls: image/crop/alt, large heading, description display/collapse, surface, Phosphor icon, badge text/color/style/size, link and button class. These reuse the existing CMS field components and schemas; no separate comparison card presets are maintained.
2. Add shared rows. Enter each row label once, then one value for every option ID. Reordering options or values preserves the associations. Renaming an option ID requires updating its value references.
3. Choose Text, Number, Percentage, Meter or Stat. Text requires `text`; other presentations require a numeric `value`. The optional unit can be shared by a row or overridden per value. Percentages use `%` by default.
4. Meter rows always show a bar. Percentage, number and Stat rows can also enable `showMeter`. The common row maximum is either explicitly authored, 100 for percentages, or the highest value in that row. An all-zero row uses a maximum of 1. Meter values must be nonnegative and cannot exceed the common maximum. Never compare differing units on the same meter row.
5. Optional semantic colors use the existing daisyUI theme. Cell color overrides row color. Stat surfaces use the matching content color; ordinary numbers remain readable in the normal text color. Colors never replace visible labels and values.
6. Add optional summary Stats, which render directly below the comparison cards and before the explanation, formula and source links. Native `stats-vertical lg:stats-horizontal` stacks the summary on mobile and displays it side by side on desktop. Summary numbers and formulas are authored, not automatically calculated or executed.
7. Summary Stats and individual values presented as Stat support `iconName`, `image`, `textColor` and `iconColor`. Use the ordinary Phosphor name field and max-one Card image picker with alt text and crop. A resolved image replaces the icon in native `stat-figure > avatar`; removing the image restores the selected icon. Icons are decorative, while images retain their authored alt text. Colors are separate, validated daisyUI theme choices; Default inherits the current surface content color. Text color applies to the title, value and description. Use matching content colors on colored surfaces. Background/meter `color` remains independent. No background is applied by default. Stat rows inside Cards have `px-0` only without an explicit background; the summary retains native Stat padding.

All numeric fields store JSON numbers, including decimals. Row and option IDs must be unique. Every row must cover the complete option set, without unknown or duplicate references. Malformed data fails schema validation/build instead of silently dropping values. Source links accept root-relative paths and HTTP(S), excluding credentials and executable URLs. All prose is escaped plain text.

## Minimal source example

```json
{
  "_block": "dataComparison",
  "id": "comparison",
  "heading": "Compare the alternatives",
  "dataComparison": {
    "options": [
      { "id": "one", "title": "Alternative one" },
      { "id": "two", "title": "Alternative two" }
    ],
    "rows": [
      {
        "id": "availability",
        "label": "Availability",
        "presentation": "text",
        "values": [
          { "optionId": "one", "text": "Included" },
          { "optionId": "two", "text": "Optional" }
        ]
      },
      {
        "id": "capacity",
        "label": "Capacity",
        "presentation": "stat",
        "unit": "units",
        "showMeter": true,
        "maximum": 100,
        "values": [
          { "optionId": "one", "value": 40 },
          { "optionId": "two", "value": 80 }
        ]
      }
    ]
  }
}
```

## Rendering and accessibility

`DataComparison.astro` renders each option through the shared `ContentCard.astro`, including native `card`, `card-body`, `card-title`, `card-actions`, badge and `card-icon` handling. `CardContent.astro` shares the ordinary heading/description markup; a supplemental content slot holds comparison rows. Regular cards keep their existing markup, spacing and interactions. `ComparisonStat.astro` shares native daisyUI `stat`, `stat-title`, `stat-value`, `stat-desc` and `stat-figure` across rows and summary. Native `stats`, `list` and `list-row` provide their containers. Shared `stat-value` typography remains authoritative; no local font scale, palette or CSS file is added. See the [native Stat examples](https://daisyui.com/components/stat/).

At 900px and above, Tailwind Grid/subgrid aligns corresponding rows even with mixed images, large headings and descriptions. Below 900px, complete option lists stack with all row labels retained. No horizontal scrolling or JavaScript is required for the data rows; optional hover descriptions use the ordinary Card behavior. Bars use actual native `<progress class="progress progress-*" value="..." max="...">` elements and theme colors. Their visual element is hidden from the accessibility tree inside a named `role="meter"` wrapper, which exposes min/max/current and readable value text for a static measurement. This retains native daisyUI rendering without announcing task progress or duplicate values. Explicit value/max also prevents an indeterminate state.

The `/design-system/#data-comparison-demo` gallery includes the requested fictional solar-shading illustration. Its final row has values 5, 20 and 36 on a shared maximum of 36. The demonstration is explicitly labeled illustrative and is independent of commercial proof.

## Verification

- `node --test tests/data-comparison.test.mjs tests/data-comparison-integration.test.mjs tests/data-comparison-cards.test.mjs`
- `npm run check` and `npm run build`
- Inspect the affected page and gallery on desktop/small mobile and both existing themes. Check row alignment, long labels, meter scale, visible numbers, contrast and keyboard-accessible source links.

The integration tests exercise configured field projection, actual temporary JSON save/reopen, schema reparse and page-builder dispatch. This is a file-based CMS contract test, not evidence of an authenticated hosted Pages CMS save. Owner inspection of the published demonstration remains separate from automated checks.
