const MembersAPI = require('./members_api');

async function test() {
    const mockStorage = {
        state: {
            memberCache: {}
        },
        save: () => console.log('      [Mock] State saved.')
    };

    const api = new MembersAPI(mockStorage);

    const testCases = [
        { name: "Lord GLENKINGLAS", date: "1974-12-18", house: "Lords" },
        { name: "Mr. Harper", date: "1974-12-19", house: "Commons" }
    ];

    for (const tc of testCases) {
        console.log(`\nTesting: ${tc.name} on ${tc.date} in ${tc.house}`);
        try {
            const party = await api.resolveParty(tc.name, tc.date, tc.house);
            console.log(`Result: ${party}`);
        } catch (e) {
            console.error(`Error: ${e.message}`);
        }
    }
}

test();
