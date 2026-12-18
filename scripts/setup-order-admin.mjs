import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('Kjør dette i en privat, interaktiv terminal. Passordet vises én gang.');
  process.exit(1);
}

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const password = randomBytes(32).toString('base64url');
const salt = randomBytes(16).toString('hex');
const hash = createHmac('sha256', password).update('radongruppen-order-password:' + salt).digest('hex');
const secrets = {
  ORDER_ADMIN_PASSWORD_HASH: 'hmac-sha256$' + salt + '$' + hash,
  ORDER_ADMIN_SESSION_SECRET: randomBytes(32).toString('hex'),
};

const result = spawnSync(process.execPath, [
  wrangler, 'versions', 'secret', 'bulk', '--name', 'radongruppen-no',
  '--message', 'Configure the Radongruppen order administrator',
], { cwd: root, input: JSON.stringify(secrets), encoding: 'utf8' });
if (result.status !== 0) {
  console.error('Hemmelighetene ble ikke bekreftet av Cloudflare. Sjekk Wrangler-innlogging og Worker-tilgang.');
  process.exit(1);
}

console.log('Brukernavn: ordreansvarlig');
console.log('Passord: ' + password);
console.log('Lagre passordet i passordbehandleren nå. Skriv deretter at oppsettet er ferdig, uten å dele passordet.');
