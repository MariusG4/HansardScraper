const { chromium } = require('playwright');

async function runSmokeTest() {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    });
    const page = await context.newPage();
    
    try {
        const url = 'https://hansard.parliament.uk/search/Contributions?startDate=1971-01-01&endDate=1974-12-31&searchTerm=Belfast&partial=False&sortOrder=1';
        console.log(`Navigating to: ${url}`);
        await page.goto(url, { waitUntil: 'load', timeout: 60000 });
        
        await page.waitForTimeout(5000);
        
        console.log('Final URL:', page.url());
        
        const links = await page.$$eval('a', anchors => anchors.map(a => ({href: a.href, text: a.innerText.trim()})));
        console.log('Total links found:', links.length);
        
        const debateLinks = links.filter(l => l.href.includes('/debates/'));
        console.log('Debate links found:', debateLinks.length);
        if (debateLinks.length > 0) {
            console.log('Sample debate link:', debateLinks[0]);
        } else {
            console.log('Sample links:', links.slice(0, 20));
        }

    } catch (err) {
        console.error('Error:', err);
    } finally {
        await browser.close();
    }
}

runSmokeTest();
