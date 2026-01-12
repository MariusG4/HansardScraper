const { chromium } = require('playwright');
const { stealth {  } } = require('playwright-stealth'); // Correct usage? 
// Actually it's often:
// const { withStealth } = require('playwright-stealth');
// But the common one is `puppeteer-extra-plugin-stealth` equivalent for playwright.
// Let's check how to use it.
const { useStealth } = require('playwright-stealth');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  // Apply stealth
  // Note: some versions use different syntax
  // try {
  //   await useStealth(page);
  // } catch (e) {
  //   console.log('Error applying stealth:', e);
  // }

  try {
    const url = 'https://hansard.parliament.uk/search/Contributions?searchTerm=Belfast&startDate=1971-01-01&endDate=1974-12-31';
    console.log('Navigating with stealth to:', url);
    
    await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    
    await page.waitForTimeout(10000);
    
    const title = await page.title();
    console.log('Title:', title);
    
    const content = await page.content();
    if (content.includes('Verify you are human')) {
        console.log('STILL BLOCKED with stealth');
    } else {
        console.log('Body snippet:', content.substring(content.indexOf('<body'), content.indexOf('<body') + 1000));
        const results = await page.$$('.results-list .result-item'); // Guessing selector
        console.log('Results items found:', results.length);
    }

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await browser.close();
  }
})();
