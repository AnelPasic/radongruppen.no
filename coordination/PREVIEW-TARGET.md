# Forhåndsvisning

- Prosjektet ligger på [GitHub, gren main](https://github.com/AnelPasic/radongruppen.no).
- Cloudflare Worker `radongruppen-no` serverer statiske Astro-filer og bruker en egen EU-D1 for ordrer.
- [Åpne forhåndsvisningen](https://gjennomgang-radongruppen-no.anel.workers.dev).
- Bygg fra rot med npm ci og npm run verify. Wrangler publiserer en versjon med alias gjennomgang. Cloudflare legger noindex på versjonsforhåndsvisningen.
- Domenet radongruppen.no peker fortsatt til den eksisterende installasjonen. Vipps og innsending er av på forhåndsvisningen.
- Cloudflare-tilgangen kan publisere Worker-versjoner. Workers Builds API svarte med HTTP 403 på forsøk på å lese Git-oppsettet. Den eksisterende Workeren kan kobles i Settings → Builds → Connect. CMS leser `.pages.yml` fra `main`. Autentisert redigering og lagring gjenstår å verifisere.
