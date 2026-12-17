const { chromium } = require('playwright');
const path = require('node:path');

(async () => {
  const htmlPath = path.resolve('docs/jth-manual-book.html');
  const pdfPath = path.resolve('docs/Japan-Treasure-Hunter_0.13_初心者マニュアル.pdf');
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage();
  await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' });

  const count = await page.locator('.page').count();
  const overflow = await page.locator('.page').evaluateAll((nodes) =>
    nodes
      .map((node, index) => ({
        page: index + 1,
        client: node.clientHeight,
        scroll: node.scrollHeight,
      }))
      .filter((item) => item.scroll > item.client + 2)
  );

  console.log(JSON.stringify({ count, overflow }, null, 2));
  await page.pdf({
    path: pdfPath,
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: '0', right: '0', bottom: '0', left: '0' },
  });
  await browser.close();
  console.log(pdfPath);
})();
