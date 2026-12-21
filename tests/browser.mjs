import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8787';
const checkoutOpen = process.argv.includes('--checkout-open');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Radongruppen', exact: true }).waitFor();
    const logo = page.locator('.site-brand-image--light').first();
    await logo.evaluate(img => img.decode());
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'radongruppen');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (viewport.width < 900) {
      await page.getByRole('button', { name: 'Åpne meny' }).press('Enter');
      await page.getByRole('navigation', { name: 'Mobilmeny' }).getByText('Produkter og tjenester', { exact: true }).first().waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('button', { name: 'Åpne meny' }).getAttribute('aria-expanded'), 'false');
    }
    await page.goto(origin + '/produkter/radonmaling');
    const add = page.getByRole('button', { name: 'Legg i handlekurv' });
    assert.equal(await add.count(), 3);
    await add.nth(0).click();
    await add.nth(2).click();
    let resumeConfig;
    const configGate = new Promise(resolve => { resumeConfig = resolve; });
    await page.route('**/api/shop/config', async route => {
      await configGate;
      await route.continue();
    }, { times: 1 });
    await page.getByRole('link', { name: 'Handlekurv', exact: true }).click();
    await page.locator('[data-cart-total]').waitFor();
    const numericTotal = async () => (await page.locator('[data-cart-total]').textContent()).replace(/\D/g, '');
    assert.equal(await numericTotal(), '2649');
    const quantity = page.getByRole('spinbutton', { name: 'Antall Airthings Wave' });
    await quantity.fill('2');
    resumeConfig();
    if (checkoutOpen) {
      const checkout = page.getByRole('button', { name: 'Bestill og betal med Vipps' });
      await page.locator('[data-cart-form] button[type="submit"]:enabled').waitFor();
      assert.equal(await checkout.isEnabled(), true);
      assert.equal(await page.getByRole('checkbox').evaluate(input => input.required && !input.checked), true);
      assert.equal(await page.getByText('Testbutikk. Bruk Vipps-testappen.').count(), 0);
    } else {
      await page.getByText('Vipps-betaling er ikke tilgjengelig akkurat nå.').waitFor();
    }
    await quantity.press('Tab');
    assert.equal(await numericTotal(), '4649');
    assert.equal(await quantity.evaluate(input => input === document.activeElement), false);
    await page.reload();
    await page.locator('[data-cart-total]').waitFor();
    assert.equal(await numericTotal(), '4649');
    await page.getByRole('button', { name: 'Fjern Airthings Wave' }).click();
    assert.equal(await numericTotal(), '649');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.goto(origin + '/sok?query=AlphaE');
    await page.locator('[data-search-results] a').first().waitFor();
    await page.getByRole('link', { name: /AlphaE/ }).first().waitFor();
    await page.goto(origin + '/kontakt-oss');
    assert.equal(await page.getByRole('textbox', { name: 'E-post *' }).count(), 1);
    assert.equal(await page.getByRole('checkbox').count(), 7);
    const admin = await context.request.get(origin + '/ordre/rg-00000000000000000000000000000000');
    assert.equal(admin.status(), 403);
    assert.deepEqual(errors, []);
    console.log(viewport.width + ' px: home, navigation, two products, quantities, one shipping charge, search and contact form');
    await context.close();
  }
} finally {
  await browser.close();
}
