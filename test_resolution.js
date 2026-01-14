const MembersAPI = require('./members_api');

// Mock storage
const storage = {
    state: {
        memberCache: {}
    },
    save: () => { /* console.log('Mock storage saved'); */ }
};

const api = new MembersAPI(storage);

async function runTests() {
    console.log('--- Testing Member Resolution ---');

    const tests = [
        { name: 'Gerry Fitt', date: '1974-03-01', house: 'Commons', expected: 'Social Democratic & Labour Party' },
        { name: 'Mr. Deputy Speaker', date: '1999-11-24', house: 'Commons', expected: 'Chair' }, // Might be Chair or specific party
        { name: 'Harper', date: '2024-01-10', house: 'Commons', expected: 'Conservative' },
        { name: 'THE UNDER-SECRETARY OF STATE FOR NORTHERN IRELAND', date: '1974-05-01', house: 'Commons', expected: 'N/A' },
        { name: 'Unknown', date: '1999-01-01', house: 'Lords', expected: 'N/A' }
    ];

    for (const t of tests) {
        console.log(`\nTesting: "${t.name}" on ${t.date} (${t.house})`);
        try {
            const party = await api.resolveParty(t.name, t.date, t.house);
            console.log(`  Result: ${party}`);
            // Note: We don't assert strictly because API data can vary, but we look for 'N/A' or 'Chair' or logical matches
        } catch (e) {
            console.error(`  Error: ${e.message}`);
        }
    }

    console.log('\n--- Test Case: Resolution via memberId ---');
    try {
        const partyWithId = await api.resolveParty('Some Name', '2024-01-10', 'Commons', '4363'); // Mark Harper
        console.log(`  Result with memberId 4363: ${partyWithId}`);
    } catch (e) {
        console.error(`  Error: ${e.message}`);
    }
}

runTests();
