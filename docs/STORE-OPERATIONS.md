# Drift av Radongruppens butikk

## Forhåndsvisning

Cloudflare Worker `radongruppen-no` serverer det statiske MWS-bygget og betalings-API-et. EU-databasen `radongruppen-orders` inneholder ordreskjemaet. Standardverdiene for betaling og innsending er begge av. Domenet radongruppen.no kan kobles til samme Worker etter godkjenning. Ved rollback kan integrasjonen deaktiveres eller domenet peke tilbake til dagens installasjon. Behold ordredatabasen.

## Vipps og ordrebehandling

1. Bekreft Radongruppens eget Vipps-salgssted med Express, riktig produktvariant og pris, og godkjenn oppdaterte salgsbetingelser, angrerettskjema og personverntekst. Dagens offentlige angrerettskjema har en eldre adresse.
2. Konfigurer `SHOP_ORIGIN`, `VIPPS_ENV`, `VIPPS_MSN`, `ORDER_EMAIL_FROM` og godkjent `ORDER_PROFILE_RETENTION_DAYS`. Registrer Vipps-webhook på `/api/shop/vipps` og legg `VIPPS_CLIENT_ID`, `VIPPS_CLIENT_SECRET`, `VIPPS_SUBSCRIPTION_KEY`, `VIPPS_WEBHOOK_SECRET`, `ORDER_RATE_SECRET` og `RESEND_ORDER_API_KEY` i Workerens hemmeligheter.
3. Beskytt `/ordre` og `/ordre/*` med Cloudflare Access for Radongruppens ordreansvarlige. Sett `ORDERS_ACCESS_ISSUER` og `ORDERS_ACCESS_AUD` til samme tilgang. Workeren validerer JWT før den laster ordreinformasjon. Bruk eget Vipps-testmiljø til hele flyten. Se [Vipps Express](https://developer.vippsmobilepay.com/docs/APIs/epayment-api/api-guide/features/express/) og [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
4. Før produksjonsaktivering verifiseres autorisering med to ulike produkter og frakt, avbrudd, utløp, duplikater, trekk ved utsending, refusjon, ordrebekreftelse i postkasse og anonym tilgangsnekt. `SHOP_APPROVED_TERMS` må samsvare med katalogens godkjente vilkårsversjon. Legg hemmeligheter inn i Cloudflare, med et separat godkjent oppsett for test og produksjon.

Ordrevisningen skiller mellom reservert, betalt, sendt og refundert. Ved avvik kreves kontroll mot Vipps. En kvittering fra e-postleverandøren bekrefter mottak hos leverandøren. Bruk postkassen ved testing av faktisk levering.

## Kontaktskjema

Adapteren i `lead-intake` er låst til MWS-revisjonen i `kit-lock.json`. Bruk den sentrale MWS-installasjonen for en egen Radongruppen-lead-Worker med D1, Resend og Access. Bind den som `INTAKE` med inngangspunkt `IntakeService`. Formene, ordrevarsling og e-post til kunden skal bruke verifiserte avsendere og mottakere. Etter godkjent personvernoppsett testes en innsending gjennom frontend, kvittering i D1, e-postlevering og innsyn via Access. [MWS Lead Intake](https://github.com/AnelPasic/MedonWebSystem/tree/main/kits/lead-intake)
