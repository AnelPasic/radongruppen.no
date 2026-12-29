# Forhåndsvisning

- Prosjektet ligger på [GitHub, gren main](https://github.com/AnelPasic/radongruppen.no).
- Cloudflare Worker `radongruppen-no` serverer statiske Astro-filer og bruker en egen EU-D1 for ordrer.
- [Åpne forhåndsvisningen](https://gjennomgang-radongruppen-no.anel.workers.dev).
- Workers Builds følger `main` i GitHub og kjører `npm run build` fra repoets rot. Deploykommandoen er `npx wrangler versions upload --preview-alias gjennomgang --tag "$WORKERS_CI_COMMIT_SHA"`. Den oppdaterer gjennomgangslenken med en versjon merket med Git-committen. Cloudflare svarer med `X-Robots-Tag: noindex` på forhåndsvisningen.
- `radongruppen.no` er koblet til Workeren. Gjennomgangslenken følger `main` med nye kjøp og kontaktskjema av. Produksjonsversjonen aktiveres separat med domenet og innstillingene fra [driftsinstruksen](../docs/STORE-OPERATIONS.md).
- [Pages CMS](https://app.pagescms.org/github/AnelPasic/radongruppen.no/main) lagrer redigeringer på `main`. En autentisert testlagring av forsidens sidetittel opprettet GitHub-commit `f642764`, startet [Cloudflare-bygget](https://dash.cloudflare.com/f772a1f16c82756f67e76357c4e5adaf/workers/services/view/radongruppen-no/production/builds/a1a0d6cf-b885-4ca9-89a3-b369216ca153) og viste testtittelen på gjennomgangslenken. Testtittelen er tilbakeført.
