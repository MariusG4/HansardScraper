const { chromium } = require('playwright');
const ExcelJS = require('exceljs');

const KEYWORDS = ["Northern Ireland", "Northern Irish", "Belfast"];
const DATE_RANGES = [
    { start: "1971-01-01", end: "1974-12-31" },
    { start: "1993-01-01", end: "1999-12-31" }
];

const JOBS = [];
for (const kw of KEYWORDS) {
    for (const dr of DATE_RANGES) {
        JOBS.push({ keyword: kw, startDate: dr.start, endDate: dr.end });
    }
}

async function runScraper() {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        viewport: { width: 1280, height: 720 },
        extraHTTPHeaders: {
            'Accept-Language': 'en-GB,en-US;q=0.9,en;q=0.8'
        }
    });

    const allContributions = new Map(); // GUID -> data

    for (const job of JOBS) {
        console.log(`\nStarting job: "${job.keyword}" (${job.startDate} to ${job.endDate})`);
        const page = await context.newPage();
        
        try {
            // Updated URL format based on testing
            const searchUrl = `https://hansard.parliament.uk/search/Contributions?startDate=${job.startDate}&endDate=${job.endDate}&searchTerm=${encodeURIComponent(job.keyword)}&partial=False&sortOrder=1`;
            
            console.log(`Navigating to: ${searchUrl}`);
            await page.goto(searchUrl, { waitUntil: 'load', timeout: 60000 });
            
            // Wait for results list to appear
            await page.waitForTimeout(8000); 
            
            let contributionUrls = new Set();
            let hasMore = true;
            let pageCount = 1;
            
            while (hasMore) {
                console.log(`Scanning results page ${pageCount}...`);
                
                const links = await page.$$eval('a', anchors => 
                    anchors.map(a => a.href)
                           .filter(href => (href.includes('/Commons/') || href.includes('/Lords/')) && href.includes('/debates/') && href.includes('#contribution-'))
                );
                
                for (const url of links) {
                    contributionUrls.add(url);
                }
                
                console.log(`URLs collected so far: ${contributionUrls.size}`);
                
                // Pagination: Look for a "Next" button
                const nextLink = await page.$('a.next-page, li.next a, a[rel="next"]');
                if (nextLink) {
                    console.log('Clicking Next page...');
                    await nextLink.click();
                    pageCount++;
                    await page.waitForTimeout(5000);
                } else {
                    // Try scrolling to trigger infinite scroll if applicable
                    await page.evaluate(() => window.scrollBy(0, document.body.scrollHeight));
                    await page.waitForTimeout(3000);
                    
                    const newLinksCount = await page.$$eval('a', anchors => 
                        anchors.filter(a => a.href.includes('#contribution-')).length
                    );
                    
                    // If no "Next" and no new items after scroll, we are exhausted
                    if (newLinksCount <= links.length) {
                        hasMore = false;
                    } else {
                        pageCount++;
                    }
                }
                
                if (pageCount > 100) break; // Hard limit
            }
            
            console.log(`Total URLs for this job: ${contributionUrls.size}`);
            
            for (const url of contributionUrls) {
                const guid = url.split('#contribution-')[1];
                if (!guid) continue;
                
                if (allContributions.has(guid)) {
                    allContributions.get(guid).matched_terms.push(job.keyword);
                    continue;
                }
                
                console.log(`  Extracting ${guid}...`);
                const extractPage = await context.newPage();
                try {
                    await extractPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
                    const selector = `#contribution-${guid}`;
                    await extractPage.waitForSelector(selector, { timeout: 10000 }).catch(() => null);
                    
                    const data = await extractPage.evaluate((sel) => {
                        const block = document.querySelector(sel);
                        if (!block) return null;
                        
                        const speaker = block.querySelector('.member-link, .member-name')?.innerText?.trim() || 'Unknown';
                        const party = block.querySelector('.member-party')?.innerText?.trim() || '';
                        const text = Array.from(block.querySelectorAll('p')).map(p => p.innerText.trim()).join(' ') || block.innerText.trim();
                        const date = document.querySelector('.date')?.innerText?.trim() || '';
                        
                        return { speaker, party, text, date };
                    }, selector);
                    
                    if (data) {
                        allContributions.set(guid, {
                            guid,
                            date: data.date,
                            house: url.includes('/Commons/') ? 'Commons' : 'Lords',
                            speaker: data.speaker,
                            party: data.party,
                            text: data.text,
                            url: url,
                            matched_terms: [job.keyword]
                        });
                    }
                } catch (e) {
                    console.error(`    Error extracting ${guid}: ${e.message}`);
                } finally {
                    await extractPage.close();
                }
                
                await new Promise(r => setTimeout(r, 1000)); // Rate limit
            }

        } catch (err) {
            console.error(`Error in job ${job.keyword}: ${err.message}`);
        } finally {
            await page.close();
        }
    }

    await browser.close();
    await exportToExcel(Array.from(allContributions.values()));
}

async function exportToExcel(data) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Contributions');
    
    worksheet.columns = [
        { header: 'GUID', key: 'guid', width: 40 },
        { header: 'Date', key: 'date', width: 15 },
        { header: 'House', key: 'house', width: 10 },
        { header: 'Speaker', key: 'speaker', width: 30 },
        { header: 'Party', key: 'party', width: 15 },
        { header: 'Speaker (Party)', key: 'speaker_party', width: 40 },
        { header: 'Text', key: 'text', width: 80 },
        { header: 'URL', key: 'url', width: 50 },
        { header: 'Matched Terms', key: 'matched_terms', width: 30 }
    ];
    
    data.forEach(item => {
        worksheet.addRow({
            ...item,
            speaker_party: item.party ? `${item.speaker} (${item.party})` : item.speaker,
            matched_terms: [...new Set(item.matched_terms)].join(', ')
        });
    });
    
    await workbook.xlsx.writeFile('Hansard_Contributions.xlsx');
    console.log('Exported to Hansard_Contributions.xlsx');
}

runScraper().catch(console.error);
