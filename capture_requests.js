const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();
  
  page.on('request', request => {
    if (request.url().includes('api') || request.url().includes('search')) {
        console.log('>>', request.method(), request.url());
    }
  });

  page.on('response', response => {
    if (response.url().includes('api') || response.url().includes('search')) {
        console.log('<<', response.status(), response.url());
    }
  });

  try {
    console.log('Navigating to Hansard Search...');
    await page.goto('https://hansard.parliament.uk/search', { waitUntil: 'networkidle' });
    
    await page.fill('#SearchTerm', 'Belfast');
    await page.fill('#StartDate', '01/01/1971');
    await page.fill('#EndDate', '31/12/1974');
    
    console.log('Clicking Search...');
    await page.click('button:has-text("Search")');
    
    await page.waitForTimeout(10000);
    
    console.log('Current URL:', page.url());

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await browser.close();
  }
})();
