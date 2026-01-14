const MembersAPI = require('./members_api');
const fs = require('fs');
const path = require('path');

const STATE_FILE = path.join(__dirname, 'state_test.json');

class MockStorage {
    constructor() {
        this.state = {
            memberCache: {}
        };
    }
    save() {
        // Mock save
    }
}

async function verify() {
    const storage = new MockStorage();
    const membersAPI = new MembersAPI(storage);

    const testCases = [
        { name: "Lord GLENKINGLAS", date: "1974-12-18", house: "Lords" },
        { name: "Mr. Harper", date: "1974-12-19", house: "Commons" },
        { name: "Lord SHACKLETON", date: "1974-12-18", house: "Lords" }
    ];

    console.log("--- Starting Verification ---");

    for (const tc of testCases) {
        console.log(`Testing: ${tc.name} on ${tc.date} (${tc.house})`);
        const party = await membersAPI.resolveParty(tc.name, tc.date, tc.house);
        console.log(`Resolved Party: ${party}`);
        console.log("---------------------------");
    }
}

verify().catch(console.error);
