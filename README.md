# Radongruppen.no

Nettsted og butikk for Radongruppen AS. Astro-starteren fra Medon Web System er eksportert fra revisjon 916e1ffd476a180be2abc7fba4b9567c1d5914ce og bruker et lyst daisyUI-tema.

## Utvikling

1. Kjør `npm ci` med Node-versjonen i `.node-version`.
2. Bruk `npm run verify` for CMS-validering, relevante MWS- og butikktester, typekontroll og helt bygg med Pagefind.
3. Bruk `npm run preview` for å åpne det bygde nettstedet med Cloudflare-runtime og lokal D1 på 127.0.0.1:8787.
4. Kjør `node tests/browser.mjs` mot lokal forhåndsvisning. Testen bruker installert Google Chrome.

## Innhold og nettbutikk

- [Åpne Radongruppen i Pages CMS](https://app.pagescms.org/github/AnelPasic/radongruppen.no/main). Bruk **Forside**, **Eksisterende sider**, **Globale Elementer** og **Nettbutikk** for å redigere. Varepriser oppgis i øre.
- `src/content/legacy-urls.json` er URL-listen fra Concrete-sitemapet. Wordmark, menyer, sider og produktkatalog hentes fra de Git-baserte Pages CMS-kildene. Eksisterende URL-slugger er skrivebeskyttet i CMS.
- `public/_redirects` inneholder de gamle medie- og dokumentadressene. Ett dokument kan nås via flere tidligere adresser.
- Nettbutikken har Sporfilm SPAR, AlphaE og Airthings Wave med dagens varepriser. Ordresummen har ett tillegg på 99 kr for Hjem i posten til adresser i Norge. Dagens minste bestilling på to sporfilmer er videreført.
- Kunder går fra handlekurven til Vipps Express. Vipps godkjenner beløpet og deler leveringsopplysninger. Ordreansvarlig pakker ordren og bekrefter utsending. Workeren verifiserer full belastning hos Vipps før ordren markeres som sendt.
- Kontaktskjemaet og tjenesteskjemaene bruker den offisielle MWS Lead Intake-adapteren. Målerapport fra borettslag kan sendes til den oppgitte e-postadressen.

## Cloudflare

Se [forhåndsvisning og mål](coordination/PREVIEW-TARGET.md) og [aktivering av betaling og skjema](docs/STORE-OPERATIONS.md).
