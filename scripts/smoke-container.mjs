import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [], backendRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().includes('supabase.co')) backendRequests.push(request.url()); });
  await page.goto(process.env.SMOKE_URL ?? 'http://127.0.0.1:3300');
  await page.getByRole('button',{name:/^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/}).click();
  assert.equal(await page.locator('main').getAttribute('lang'),'kn-IN');
  assert.ok(await page.getByText('ಸ್ಥಳೀಯ ಡೆಮೊ',{exact:true}).count());
  await page.locator('#typed-turn').fill('P102');
  await page.getByRole('button',{name:'ಕಳುಹಿಸಿ',exact:true}).click();
  await page.getByText('ಈಗ ಈ ಐಡಿಯನ್ನು ಪರಿಶೀಲಿಸಲು ರೋಗಿಯ ಹೆಸರು ಹೇಳಿ.').waitFor();
  assert.equal(await page.getByText('Lakshmi',{exact:true}).count(),0);
  await page.locator('#typed-turn').fill('ಲಕ್ಷ್ಮಿ');
  await page.getByRole('button',{name:'ಕಳುಹಿಸಿ',exact:true}).click();
  await page.getByText(/ಭೇಟಿಯ ವಿಧ ಯಾವುದು/).waitFor();
  await page.screenshot({path:'test-results/docker-smoke.png',fullPage:true});
  assert.deepEqual(errors,[]); assert.deepEqual(backendRequests,[]);
  console.log('PASS: no-key Docker UI, Kannada default, exact ID/name verification, no Supabase requests or page errors');
} finally { await browser.close(); }
