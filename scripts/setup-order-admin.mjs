import { spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hashOrderAdminPassword, orderAdminPasswordAlphabet, orderAdminUsername } from '../worker/order-auth.mjs';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('Kjør dette i en privat, interaktiv terminal. Passordet vises én gang.');
  process.exit(1);
}

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const password = Array.from({ length: 8 }, () => orderAdminPasswordAlphabet[randomInt(orderAdminPasswordAlphabet.length)]).join('');
const salt = randomBytes(16).toString('hex');
const sessionSecret = randomBytes(32).toString('hex');
const secrets = {
  ORDER_ADMIN_PASSWORD_HASH: await hashOrderAdminPassword(password, sessionSecret, salt),
  ORDER_ADMIN_SESSION_SECRET: sessionSecret,
};

const result = spawnSync(process.execPath, [
  wrangler, 'versions', 'secret', 'bulk', '--name', 'radongruppen-no',
  '--message', 'Configure the Radongruppen order administrator',
], { cwd: root, input: JSON.stringify(secrets), encoding: 'utf8' });
if (result.status !== 0) {
  console.error('Hemmelighetene ble ikke bekreftet av Cloudflare. Sjekk Wrangler-innlogging og Worker-tilgang.');
  process.exit(1);
}

console.log('Brukernavn: ' + orderAdminUsername);
console.log('Passord: ' + password);
console.log('Lagre passordet i passordbehandleren nå. Skriv deretter at oppsettet er ferdig, uten å dele passordet.');
