const axios = require('axios');

async function debugHistorical(name) {
    console.log(`\n--- SearchHistorical: "${name}" ---`);
    const url = 'https://members-api.parliament.uk/api/Members/SearchHistorical';
    try {
        const res = await axios.get(url, { params: { name } });
        console.log(`Found: ${res.data.items ? res.data.items.length : 0} items`);
        if (res.data.items && res.data.items.length > 0) {
            res.data.items.forEach(i => {
                const v = i.value;
                console.log(` - ${v.nameDisplayAs} (ID: ${v.id}) Status: ${v.latestHouseMembership?.membershipStatus?.statusDescription}`);
            });
        }
    } catch (e) {
        console.error(`Error: ${e.message}`);
    }
}

async function run() {
    await debugHistorical('Noble');
    await debugHistorical('Major'); // John Major, MP since 1979
    await debugHistorical('Callaghan'); // James Callaghan, MP until 1987
}

run();
