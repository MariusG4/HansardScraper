const { firefox } = require('playwright');

(async () => {
  const browser = await firefox.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0'
  });
  const page = await context.newPage();
  try {
    const url = 'https://hansard.parliament.uk/search/Contributions?searchTerm=Belfast&startDate=1971-01-01&endDate=1974-12-31';
    console.log('Navigating with Firefox to:', url);
    await page.goto(url, { waitUntil: 'networkidle' });
    
    await page.waitForTimeout(10000);
    
    console.log('Title:', await page.title());
    const count = await page.locator('.results-count').innerText().catch(() => 'No count');
    console.log('Count:', count);

    const bodyText = await page.innerText('body');
    if (bodyText.includes('Verify you are human')) {
        console.log('Blocked by Cloudflare on Firefox too');
    } else {
        console.log('Snippet:', bodyText.substring(0, 500));
    }

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await browser.close();
  }
})();
