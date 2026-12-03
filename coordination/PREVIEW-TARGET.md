# Forhåndsvisning

- Prosjektet ligger på [GitHub, gren main](https://github.com/AnelPasic/radongruppen.no).
- Cloudflare Worker `radongruppen-no` serverer statiske Astro-filer og bruker en egen EU-D1 for ordrer.
- [Åpne forhåndsvisningen](https://gjennomgang-radongruppen-no.anel.workers.dev).
- Bygg fra rot med npm ci og npm run verify. Wrangler publiserer en versjon med alias gjennomgang. Cloudflare legger noindex på versjonsforhåndsvisningen.
- Domenet radongruppen.no peker fortsatt til den eksisterende installasjonen. Vipps og innsending er av på forhåndsvisningen.
- [Pages CMS](https://app.pagescms.org/github/AnelPasic/radongruppen.no/main) er koblet til `main`. En autentisert endring i forsidens sidetittel ble lagret i GitHub som `22f3f81`, åpnet igjen i editoren og verifisert på Cloudflare-versjon `fb5d2fe1` etter manuell publisering. Testtittelen er tilbakeført.
- Automatisk publisering krever GitHub-tilkobling i den eksisterende Workeren under **Settings → Builds → Connect**. Workers Builds API svarte med HTTP 403 for den tilgjengelige Wrangler-innloggingen.
