const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();
  try {
    console.log('Navigating to Hansard Search Page...');
    await page.goto('https://hansard.parliament.uk/search', {
        waitUntil: 'networkidle'
    });
    
    const inputs = await page.$$eval('input', el => el.map(i => ({ name: i.name, id: i.id, placeholder: i.placeholder, type: i.type })));
    console.log('Inputs found:', inputs);
    
    const buttons = await page.$$eval('button', el => el.map(b => ({ text: b.innerText, id: b.id, name: b.name })));
    console.log('Buttons found:', buttons);

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await browser.close();
  }
})();
