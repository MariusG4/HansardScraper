const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 720 }
  });
  const page = await context.newPage();
  try {
    console.log('Navigating to Hansard Search...');
    await page.goto('https://hansard.parliament.uk/search', { waitUntil: 'networkidle' });
    
    await page.fill('#SearchTerm', 'Belfast');
    await page.fill('#StartDate', '01/01/1971');
    await page.fill('#EndDate', '31/12/1974');
    await page.click('button:has-text("Search")');
    
    await page.waitForTimeout(10000);
    
    console.log('Final URL:', page.url());
    
    const bodyText = await page.innerText('body');
    console.log('Body snippet:', bodyText.substring(0, 1000));
    
    // List all text on the page that might be tabs
    const links = await page.$$eval('a', anchors => anchors.map(a => a.innerText.trim()).filter(t => t.length > 3));
    console.log('Links on page:', links);

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await browser.close();
  }
})();
