// tools/verify-site.ts
// Claude Code's own check of the site in a real browser (Playwright, a development-only dependency; Karl agreed
// 2026-11-29). Read-only: it only loads pages (GET), never presses anything that changes data.
// For each page, at phone width (360 px) and desktop width (1280 px): the page loads, the sandbox banner shows,
// the page does not scroll sideways (SRF-PUB-008), the browser reports no errors; and a full-page screenshot.
//
//   COMMONS_LINK_TOKEN=<token from a review link> npx tsx tools/verify-site.ts [--url <base>] [--out <dir>] [--pages /a,/b]
//
// The token is read from the environment so it stays out of the shell history and the output. It is sent only to
// the site being checked.

import fs from 'fs';
import path from 'path';
import { chromium, Page } from 'playwright';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const base = arg('url', 'https://livingsystems-production.up.railway.app').replace(/\/$/, '');
const out = path.resolve(arg('out', 'verify-output'));
const pages = arg('pages', '/,/questions,/questions/q6-polycrisis,/design,/steward,/operations,/agents,/agents/curator,/artifacts/lawrence-2022,/growth,/state').split(',');
const viewports = [
  { name: 'phone', width: 360, height: 800 },
  { name: 'desktop', width: 1280, height: 900 },
];
const BANNER = 'Draft site: what happens here may be deleted.';

interface Result { page: string; viewport: string; status: number; problems: string[]; screenshot: string }

async function check(page: Page, url: string, viewport: string): Promise<Result> {
  const errors: string[] = [];
  page.removeAllListeners('console');
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const res = await page.goto(base + url, { waitUntil: 'networkidle' });
  const status = res?.status() ?? 0;
  const problems: string[] = [];
  if (status !== 200) problems.push(`status ${status}`);
  const text = await page.textContent('body');
  if (!text?.includes(BANNER)) problems.push('sandbox banner missing');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) problems.push(`page scrolls sideways by ${overflow} px`);
  for (const e of errors) problems.push(`browser error: ${e.slice(0, 160)}`);
  const file = path.join(out, `${viewport}${url === '/' ? '-home' : url.replace(/[^\w]+/g, '-')}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return { page: url, viewport, status, problems, screenshot: file };
}

async function main() {
  const token = process.env.COMMONS_LINK_TOKEN;
  if (!token) throw new Error('Set COMMONS_LINK_TOKEN to the token from a review link (the part after /r/).');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const results: Result[] = [];
  try {
    for (const v of viewports) {
      const context = await browser.newContext({ viewport: { width: v.width, height: v.height } });
      const page = await context.newPage();
      // Opening the link sets the session cookie, as it does for a person
      const enter = await page.goto(`${base}/r/${token}`, { waitUntil: 'networkidle' });
      if (!enter || enter.status() !== 200) throw new Error(`The link was refused (${enter?.status()}).`);
      for (const url of pages) results.push(await check(page, url, v.name));
      await context.close();
    }
  } finally {
    await browser.close();
  }
  let failed = 0;
  for (const r of results) {
    if (r.problems.length) failed++;
    console.log(`${r.problems.length ? 'FAIL' : 'ok  '}  ${r.viewport.padEnd(7)} ${r.page}${r.problems.map((p) => `\n        - ${p}`).join('')}`);
  }
  console.log(`${results.length - failed} of ${results.length} page views passed. Screenshots in ${out}`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
