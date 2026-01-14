const { Camoufox } = require('@hieutran094/camoufox-js');
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const MembersAPI = require('./members_api');

const KEYWORDS = ["Northern Ireland", "Northern Irish", "Belfast"];
const DATE_RANGES = [
    { start: "1971-01-01", end: "1974-12-31" },
    { start: "1993-01-01", end: "1999-12-31" }
];

const STATE_FILE = path.join(__dirname, 'state.json');
const LOG_FILE = path.join(__dirname, 'scraper.log');

class Logger {
    static log(message) {
        const timestamp = new Date().toISOString();
        const formatted = `[${timestamp}] ${message}`;
        console.log(formatted);
        fs.appendFileSync(LOG_FILE, formatted + '\n');
    }
    static error(message) {
        const timestamp = new Date().toISOString();
        const formatted = `[${timestamp}] ERROR: ${message}`;
        console.error(formatted);
        fs.appendFileSync(LOG_FILE, formatted + '\n');
    }
}

class Storage {
    constructor() {
        this.state = {
            completedJobs: [],
            discoveredUrls: {},
            processedContributions: {},
            memberCache: {}
        };
        this.load();
    }

    load() {
        if (fs.existsSync(STATE_FILE)) {
            try {
                const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
                this.state = { ...this.state, ...data };
                Logger.log('State loaded successfully.');
            } catch (e) {
                Logger.error(`Failed to load state: ${e.message}. Starting fresh.`);
            }
        }
    }

    save() {
        try {
            fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2));
        } catch (e) {
            Logger.error(`Failed to save state: ${e.message}`);
        }
    }

    isJobCompleted(jobId) {
        return this.state.completedJobs.includes(jobId);
    }

    markJobCompleted(jobId) {
        if (!this.state.completedJobs.includes(jobId)) {
            this.state.completedJobs.push(jobId);
            this.save();
        }
    }

    addDiscoveredUrls(jobId, urls) {
        if (!this.state.discoveredUrls[jobId]) {
            this.state.discoveredUrls[jobId] = [];
        }
        const existing = new Set(this.state.discoveredUrls[jobId]);
        urls.forEach(u => existing.add(u));
        this.state.discoveredUrls[jobId] = Array.from(existing);
        this.save();
    }

    saveContribution(guid, data) {
        this.state.processedContributions[guid] = data;
        this.save();
    }
}

const storage = new Storage();
const membersAPI = new MembersAPI(storage);

const JOBS = [];
for (const kw of KEYWORDS) {
    for (const dr of DATE_RANGES) {
        JOBS.push({ 
            keyword: kw, 
            startDate: dr.start, 
            endDate: dr.end,
            id: `${kw}|${dr.start}|${dr.end}`
        });
    }
}

async function runScraper() {
    Logger.log('Launching Camoufox (Headless: False)...');
    const browser = await Camoufox({
        headless: false
    });
    const context = await browser.newContext();

    for (const job of JOBS) {
        if (storage.isJobCompleted(job.id)) {
            Logger.log(`Skipping already completed job: ${job.id}`);
            continue;
        }

        Logger.log(`Starting job: "${job.keyword}" (${job.startDate} to ${job.endDate})`);
        const page = await context.newPage();
        
        try {
            const searchUrl = `https://hansard.parliament.uk/search/Contributions?startDate=${job.startDate}&endDate=${job.endDate}&searchTerm=${encodeURIComponent(job.keyword)}&partial=False&sortOrder=1`;
            
            Logger.log(`Navigating to: ${searchUrl}`);
            await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
            
            await page.waitForTimeout(8000); 
            
            let contributionUrls = new Set(storage.state.discoveredUrls[job.id] || []);
            Logger.log(`Starting with ${contributionUrls.size} previously discovered URLs.`);



            let hasMore = true;
            let pageCount = 1;
            
            while (hasMore) {
                Logger.log(`Scanning results page ${pageCount}...`);
                
                // Explicit wait as requested to ensure page load
                await page.waitForTimeout(2000);
                
                // Ensure results container/text is present
                await page.waitForSelector('.result-text', { timeout: 10000 }).catch(() => {});

                let links = await page.$$eval('a', anchors => 
                    anchors.map(a => a.href)
                           .filter(href => (href.includes('/Commons/') || href.includes('/Lords/')) && href.includes('/debates/') && href.includes('#contribution-'))
                );
                
                // Retry if no links found (potential slow load)
                if (links.length === 0) {
                    Logger.log('No links found initially, waiting and retrying...');
                    await page.waitForTimeout(3000);
                    links = await page.$$eval('a', anchors => 
                        anchors.map(a => a.href)
                               .filter(href => (href.includes('/Commons/') || href.includes('/Lords/')) && href.includes('/debates/') && href.includes('#contribution-'))
                    );
                }
                
                let newlyAdded = 0;
                for (const url of links) {
                    if (!contributionUrls.has(url)) {
                        contributionUrls.add(url);
                        newlyAdded++;
                    }
                }
                
                if (newlyAdded > 0) {
                    storage.addDiscoveredUrls(job.id, Array.from(contributionUrls));
                    Logger.log(`Added ${newlyAdded} new URLs. Total: ${contributionUrls.size}`);
                }
                
                const nextButtonSelector = 'li.next a, a.next-page, a[rel="next"]';
                let nextLink = null;
                let retries = 0;
                
                while (!nextLink && retries < 3) {
                    try {
                        // Wait for pagination container to ensure page is fully loaded
                        await page.waitForSelector('ul.pagination', { timeout: 10000 }).catch(() => {});
                        nextLink = await page.$(nextButtonSelector);
                        if (!nextLink) {
                            retries++;
                            if (retries < 3) {
                                Logger.log(`Next button not found, retrying (${retries}/3)...`);
                                await page.waitForTimeout(2000);
                            }
                        }
                    } catch (e) {
                        Logger.error(`Error looking for next button: ${e.message}`);
                        retries++;
                    }
                }

                if (nextLink) {
                    Logger.log('Clicking Next page...');
                    try {
                        await Promise.all([
                            page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}),
                            nextLink.click()
                        ]);
                        pageCount++;
                        // Extra wait to be safe with Cloudflare/rendering
                        await page.waitForTimeout(5000);
                    } catch (e) {
                         Logger.error(`Next link click failed: ${e.message}`);
                         // If click failed, we might want to try reloading current page or just retry loop will handle it?
                         // For now, let's log and continue, hoping next iteration finds it or we exit.
                    }
                } else {
                    Logger.log('Next button NOT found.');
                    
                    // Debugging: Log pagination HTML
                    const paginationHtml = await page.$eval('ul.pagination', el => el.outerHTML).catch(() => 'Pagination container not found');
                    Logger.log(`Pagination HTML at stop: ${paginationHtml}`);
                    
                    const currentUrl = page.url();
                    Logger.log(`Stopped at URL: ${currentUrl}`);

                    // Check if strictly last page?
                    // User snippet: <li class="last">...</li>
                    // If we don't see li.next, we might be at the end.
                    // But let's fallback to the scroll check just in case, or just stop if we are sure.
                    // Given the user's snippet, real last page might NOT have li.next.
                    
                    // Fallback to infinite scroll check only if pagination is truly missing/broken
                    await page.evaluate(() => window.scrollBy(0, document.body.scrollHeight));
                    await page.waitForTimeout(3000);
                    
                    const currentLinksCount = await page.$$eval('a', anchors => 
                        anchors.filter(a => a.href.includes('#contribution-')).length
                    );
                    
                    if (currentLinksCount <= links.length) {
                        // If we really can't find next button and scrolling didn't add items, assume end.
                        hasMore = false;
                    } else {
                        pageCount++;
                    }
                }
                
                // Removed 100-page limit to allow fetching all results
                // if (pageCount > 100) break; 
            }
            
            Logger.log(`Finished scanning. Total URLs for this job: ${contributionUrls.size}`);
            
            const debateGroups = {};
            for (const url of contributionUrls) {
                const [baseUrl, guid] = url.split('#contribution-');
                if (!guid) continue;
                if (!debateGroups[baseUrl]) debateGroups[baseUrl] = [];
                debateGroups[baseUrl].push({ guid, url });
            }

            const baseUrls = Object.keys(debateGroups);
            Logger.log(`Grouped ${contributionUrls.size} URLs into ${baseUrls.length} debates.`);

            for (const baseUrl of baseUrls) {
                const group = debateGroups[baseUrl];
                const pendingGuids = group.filter(item => !storage.state.processedContributions[item.guid]);
                
                if (pendingGuids.length === 0) {
                    for (const item of group) {
                        if (storage.state.processedContributions[item.guid]) {
                            if (!storage.state.processedContributions[item.guid].matched_terms.includes(job.keyword)) {
                                storage.state.processedContributions[item.guid].matched_terms.push(job.keyword);
                                storage.save();
                            }
                        }
                    }
                    continue;
                }

                Logger.log(`Processing debate: ${baseUrl} (${pendingGuids.length} pending)`);
                const extractPage = await context.newPage();
                try {
                    let retryCount = 0;
                    let success = false;
                    while (retryCount < 3 && !success) {
                        try {
                            await extractPage.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
                            success = true;
                        } catch (e) {
                            retryCount++;
                            Logger.error(`      Timeout on ${baseUrl}. Retry ${retryCount}/3...`);
                            await new Promise(r => setTimeout(r, 5000 * retryCount));
                        }
                    }

                    if (!success) {
                        Logger.error(`      Skipping debate after 3 failures.`);
                        await extractPage.close();
                        continue;
                    }

                    for (const item of pendingGuids) {
                        const selector = `#contribution-${item.guid}`;
                        await extractPage.waitForSelector(selector, { timeout: 10000 }).catch(() => null);
                        
                        const data = await extractPage.evaluate((sel) => {
                            const block = document.querySelector(sel);
                            if (!block) return null;
                            
                            // Updated selectors for older/newer Hansard pages
                            const speakerLink = block.querySelector('.member-link, .member-name');
                            let memberId = null;
                            if (speakerLink && speakerLink.href) {
                                const idMatch = speakerLink.href.match(/Members\/Member\/(\d+)/i);
                                if (idMatch) memberId = idMatch[1];
                            }
                            if (!memberId) {
                                memberId = block.getAttribute('data-member-id') || block.getAttribute('data-memberid');
                            }

                            let speaker = 
                                block.querySelector('.primary-text')?.innerText?.trim() || 
                                speakerLink?.innerText?.trim() || 
                                block.getAttribute('data-share-title')?.replace('Contribution by ', '')?.trim() ||
                                'Unknown';
                            
                            const partyScraped = block.querySelector('.member-party')?.innerText?.trim() || '';
                            const text = Array.from(block.querySelectorAll('p')).map(p => p.innerText.trim()).join(' ') || block.innerText.trim();
                            const date = document.querySelector('.date, .debate-date')?.innerText?.trim() || '';
                            
                            // Fallback for speaker name at the end of text: [ Mr. Harper.]
                            if (speaker === 'Unknown') {
                                const endBracketMatch = text.match(/—?\s*\[\s*([^\]]+?)\s*\]\.?\s*$/);
                                if (endBracketMatch) {
                                    speaker = endBracketMatch[1].trim();
                                }
                            }

                            return { speaker, partyScraped, text, date, memberId };
                        }, selector);
                        
                        // Parse date properly for API (Hansard dates are often "24 November 1999")
                        if (data) {
                            let cleanDate = data.date ? data.date.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim() : '';
                            if (!cleanDate || cleanDate.length < 5) { // Check if it's a valid-ish date string
                                const match = baseUrl.match(/\d{4}-\d{2}-\d{2}/);
                                if (match) cleanDate = match[0];
                            }

                            // Resolve Party via Official API
                            const house = baseUrl.includes('/Commons/') ? 'Commons' : 'Lords';
                            const resolvedParty = await membersAPI.resolveParty(data.speaker, cleanDate, house, data.memberId);

                            storage.saveContribution(item.guid, {
                                guid: item.guid,
                                date: cleanDate,
                                house: baseUrl.includes('/Commons/') ? 'Commons' : 'Lords',
                                speaker: data.speaker,
                                party: resolvedParty || data.partyScraped || 'Unknown',
                                text: data.text,
                                url: item.url,
                                matched_terms: [job.keyword]
                            });
                            Logger.log(`        Saved ${item.guid} (${data.speaker} - ${resolvedParty})`);
                        } else {
                            Logger.error(`        Failed to extract ${item.guid}`);
                        }
                    }
                } catch (e) {
                    Logger.error(`    Error in debate group ${baseUrl}: ${e.message}`);
                } finally {
                    await extractPage.close();
                }
                
                const delay = Math.floor(Math.random() * 3000) + 2000;
                await new Promise(r => setTimeout(r, delay));
            }

            storage.markJobCompleted(job.id);
            Logger.log(`Job completed: ${job.id}`);

        } catch (err) {
            Logger.error(`Error in job ${job.keyword}: ${err.message}`);
        } finally {
            await page.close();
        }
    }

    await browser.close();
    await exportToExcel(Object.values(storage.state.processedContributions));
}

async function exportToExcel(data) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Contributions');
    
    worksheet.columns = [
        { header: 'GUID', key: 'guid', width: 40 },
        { header: 'Date', key: 'date', width: 15 },
        { header: 'House', key: 'house', width: 10 },
        { header: 'Speaker', key: 'speaker', width: 30 },
        { header: 'Party', key: 'party', width: 25 },
        { header: 'Text', key: 'text', width: 80 },
        { header: 'URL', key: 'url', width: 50 },
        { header: 'Matched Terms', key: 'matched_terms', width: 30 }
    ];
    
    data.forEach(item => {
        worksheet.addRow({
            ...item,
            matched_terms: [...new Set(item.matched_terms)].join(', ')
        });
    });
    
    await workbook.xlsx.writeFile('Hansard_Contributions.xlsx');
    console.log('Exported to Hansard_Contributions.xlsx');
}

runScraper().catch(console.error);
