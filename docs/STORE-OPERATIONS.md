# Drift av Radongruppens butikk

## Åpen produksjonspilot

Piloten bruker [det midlertidige domenet](https://gjennomgang-radongruppen-no.anel.workers.dev), Workeren `radongruppen-no`, ordredatabasen `radongruppen-orders` og Radongruppens eget Vipps-salgssted i produksjon. Kunder kan bestille uten konto når piloten er åpen. Alle bestillinger behandles som vanlige ordrer. Testkjøperen godkjenner selv prøveordren i Vipps. Hoveddomenet og DNS inngår ikke i piloten.

## Hoveddomenet

Bruk `https://radongruppen.no` som `SHOP_ORIGIN` og `CONTACT_ORIGIN` i produksjonsversjonen. `radongruppen-intake` bruker samme adresse som `SITE_ORIGIN`. Produksjonens Vipps-webhook bruker `VIPPS_PRODUCTION_WEBHOOK_SECRET`. Gjennomgangsversjonen bruker fortsatt sitt eget domene og `VIPPS_WEBHOOK_SECRET`, slik at ordrelenker fra piloten fungerer.

Bygg nettstedet og last opp produksjonsversjonen med kommandoen under. Kontroller bindinger og signert webhook før du aktiverer versjonen for hoveddomenet. Git-bygget oppdaterer gjennomgangslenken separat.

```powershell
npm run build
npx wrangler versions upload --var 'SHOP_ORIGIN:https://radongruppen.no' --var 'CONTACT_ORIGIN:https://radongruppen.no' --var 'SHOP_ENABLED:true' --var 'CONTACT_ENABLED:true'
```

`www.radongruppen.no` går til `radongruppen.no` via Worker-ruten i `wrangler.www.jsonc`. Ruten beholder sti og søkeparametere.

## Innlogging for ordreansvarlig

Ordreansvarlig bruker `/ordre` og brukernavnet `ordreansvarlig`. Workeren validerer sesjonen på serveren før den leser eller endrer en ordre. Sesjonen varer i to timer og avsluttes i databasen ved utlogging. Innloggingsforsøk begrenses til fem per IP-adresse og 30 totalt per ti minutter.

Kjør `node scripts/setup-order-admin.mjs` i en privat, interaktiv terminal med Wrangler-tilgang til Radongruppen. Lagre det tilfeldig genererte passordet på åtte tegn i passordbehandleren. Skriptet lagrer bare passordverifikatoren `ORDER_ADMIN_PASSWORD_HASH` og sesjonsnøkkelen `ORDER_ADMIN_SESSION_SECRET` som Worker Secrets og klargjør en ny Worker-versjon. Publiser gjennomgangsversjonen med kjøp av og verifiser innlogging, avvist anonym tilgang og utlogging. Nytt passord og ny sesjonsnøkkel gjør tidligere økter ugyldige.

## Vilkår før åpning

1. Bekreft rett salgssted og Vipps Express, produktvariant, varepris og frakt. Godkjenn gjeldende salgsbetingelser, angrerettskjema og personverntekst. Ordrebekreftelsen skal inneholde vilkårene fra kjøpstidspunktet og den tilhørende PDF-en. Behold tidligere skjema på sin versjonerte sti så eldre ordrer fortsatt kan få riktig vedlegg. Sett `SHOP_APPROVED_TERMS` til godkjent katalogversjon først etter gjennomgangen.
2. Bruk `SHOP_ORIGIN` for pilotdomenet, `VIPPS_ENV=production` og `VIPPS_MSN=1208635`. Ordrebekreftelsen går via Resend fra `post@radongruppen.no`. Ordrevarselet går til `ordre@radongruppen.no` med ordrenummer og lenke til den beskyttede ordrevisningen. Leveringsprofilen beholdes i 365 dager etter utsending, kansellering eller refusjon.
3. Bekreft Vipps-webhooken på `/api/shop/vipps` og krypterte Worker-bindinger for `VIPPS_CLIENT_ID`, `VIPPS_CLIENT_SECRET`, `VIPPS_SUBSCRIPTION_KEY`, `VIPPS_WEBHOOK_SECRET`, `ORDER_RATE_SECRET`, `RESEND_ORDER_API_KEY` og de to innloggingsverdiene. Kjør D1-migreringene og verifiser at den aktive Worker-versjonen med Cron Trigger har de samme ordrebindingene og produksjonsnøklene som gjennomgangen.
4. Kontroller autorisering med flere varer og én frakt, avbrudd, utløp, duplikater, trekk ved utsending, refusjon og anonym tilgangsnekt. Kontroller at både ordrebekreftelsen og ordrevarselet faktisk kommer fram. Behold `SHOP_ENABLED=false` ved feil eller uavklarte krav. Kjør testene i et isolert miljø før nye kjøp åpnes på pilotdomenet.

Ordreoversikten viser bekreftet trekk i Vipps og utsending hver for seg. Bekreft utsending når varen er klar. Workeren kontrollerer at trekk er bekreftet før utsendingen blir registrert. Ved avvik kontrolleres ordren mot Vipps. [Vipps Express](https://developer.vippsmobilepay.com/docs/APIs/epayment-api/api-guide/features/express/)

Bruk ordrenummeret, for eksempel `RG-1001`, i kundedialogen. Ved oppslag hos Vipps finner du betalingsreferansen i ordredetaljene. Eldre ordrelenker og e-poster med den lange referansen peker fortsatt til samme ordre.

Ved rollback settes `SHOP_ENABLED=false` på pilotversjonen. Behold ordredatabasen, ordreinnloggingen, webhooken og bakgrunnsjobben slik at eksisterende bestillinger kan følges opp.

## Kontaktskjema

Adapteren i `lead-intake` bruker MWS-revisjonen i `kit-lock.json`. Gjennomgangslenken er bundet til `radongruppen-intake` via `INTAKE` og inngangspunktet `IntakeService`. Den separate databasen `radongruppen-leads` lagrer henvendelser fra kontaktskjemaet i 365 dager. Varsler går til `post@radongruppen.no` via samme Resend-konto som butikken, med egen Worker Secret `RESEND_API_KEY`. Svar på henvendelsene fra postkassen, etter samme oppsett som Femundsundet.

Den offentlige kontaktruten ligger på hoveddomenet. Backendens `/admin/` er stengt, og operatører kan kontrollere leveringsstatus med autorisert Cloudflare-tilgang. Sett mottakerne i `LEAD_TO_EMAIL`. Kontroller D1-kvittering og e-post ved godkjent test. Sett `CONTACT_ENABLED=false` for å stenge nye innsendinger og fortsatt beholde D1 og e-postjobben. [MWS Lead Intake](https://github.com/AnelPasic/MedonWebSystem/tree/main/kits/lead-intake)
