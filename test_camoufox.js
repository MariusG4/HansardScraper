const { Camoufox } = require('@hieutran094/camoufox-js');

(async () => {
    console.log('Launching Camoufox...');
    try {
        const browser = await Camoufox({
            headless: true,
            // You can add more options here like proxy, etc.
        });
        const context = await browser.newContext();
        const page = await context.newPage();
        
        console.log('Navigating to Hansard...');
        await page.goto('https://hansard.parliament.uk/search/Contributions?searchTerm=Belfast&startDate=1971-01-01&endDate=1971-01-31', {
            waitUntil: 'load'
        });
        
        console.log('Title:', await page.title());
        
        const body = await page.innerText('body');
        if (body.includes('Verify you are human')) {
            console.log('STILL BLOCKED BY CLOUDFLARE');
        } else {
            console.log('SUCCESS! Camoufox bypassed detection.');
            const links = await page.$$eval('a', anchors => anchors.filter(a => a.href.includes('#contribution-')).length);
            console.log(`Found ${links} contributions.`);
        }
        
        await browser.close();
    } catch (err) {
        console.error('Error:', err);
    }
})();
