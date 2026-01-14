const axios = require('axios');

class MembersAPI {
    constructor(storage) {
        this.storage = storage;
        // Cache structure in storage.state.memberCache = { 'CleanName': { id: 123, history: [...] } }
        if (!this.storage.state.memberCache) {
            this.storage.state.memberCache = {};
        }
    }

    cleanName(name) {
        if (!name) return '';

        // 1. Extract name from parentheses if present: "Role (Person Name)" -> "Person Name"
        const parenMatch = name.match(/\(([^)]+)\)/);
        if (parenMatch) {
            name = parenMatch[1];
        }

        // 2. Help the API by keeping common historical titles that are often part of the indexed name
        // but strip standard honorifics that are usually noise.
        const honorificsToStrip = [
            'Mr\\.', 'Mrs\\.', 'Ms\\.', 'Rt Hon\\.', 'Rt\\. Hon\\.', 'Rev\\.', 'Capt\\.', 'Captain\\b',
            'Rear-Admiral\\b', 'Admiral\\b', 'Colonel\\b', 'Major\\b', 'Lt-Col\\.', 'Dr\\.'
        ];
        // We KEEEP Lord, Baroness, Viscount, Earl, Duke, Marquess as they are often part of the 'DisplayAs' or searchable name
        
        const regex = new RegExp(`^\\s*(${honorificsToStrip.join('|')})`, 'i');
        let cleaned = name.replace(regex, '').trim();

        // 3. Collapse whitespace
        cleaned = cleaned.replace(/\s+/g, ' ').trim();

        return cleaned;
    }

    async resolveParty(rawName, dateStr, house, memberId = null) {
        if (!rawName || rawName === 'Unknown' || rawName.includes('An HON. MEMBER')) {
            return 'N/A';
        }

        // Office-only labels: If it's just a role and no memberId came from Hansard
        const isOffice = this.isOfficeRole(rawName);
        if (isOffice && !rawName.includes('(') && !memberId) {
            return 'N/A';
        }

        // Special handling for chair roles
        if (rawName.toLowerCase().includes('speaker') || 
            rawName.toLowerCase().includes('chairman') || 
            rawName.toLowerCase().includes('deputy speaker') ||
            rawName.toLowerCase().includes('the chair')) {
             const chairParty = await this.resolveChair(dateStr);
             if (chairParty && chairParty !== 'Chair') return chairParty;
             // If we can't resolve the person, return 'Speaker/Chair' as the party
             return 'Chair/Speaker';
        }

        const cleanedName = this.cleanName(rawName);
        if (!cleanedName && !memberId) return 'N/A';

        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return 'Invalid Date';
        const isoDate = date.toISOString().split('T')[0];
        const houseId = house === 'Lords' ? 2 : 1;

        // 1. Check Cache (by memberId first, then by cleanedName)
        let memberData = null;
        if (memberId && this.storage.state.memberCache[memberId]) {
            memberData = this.storage.state.memberCache[memberId];
        } else if (cleanedName && this.storage.state.memberCache[cleanedName]) {
            memberData = this.storage.state.memberCache[cleanedName];
        }

        // 2. Search if not in cache
        if (!memberData) {
            try {
                if (memberId) {
                    console.log(`      Fetching known member by ID: ${memberId}`);
                    memberData = { id: memberId, history: null };
                } else {
                    console.log(`      Searching Members API for: ${cleanedName} around ${isoDate}`);
                    memberData = await this.searchAndRankMember(cleanedName, isoDate, houseId);
                }

                if (memberData) {
                    if (memberId) this.storage.state.memberCache[memberId] = memberData;
                    if (cleanedName) this.storage.state.memberCache[cleanedName] = memberData;
                    this.storage.save();
                }
            } catch (e) {
                console.error(`      Members API search failed: ${e.message}`);
                return 'API Error';
            }
        }

        if (!memberData) return 'Not Found';

        // 3. Ensure History is loaded
        if (!memberData.history) {
            try {
                memberData.history = await this.fetchHistory(memberData.id);
                this.storage.save();
            } catch (e) {
                console.error(`      Members API history failed: ${e.message}`);
                return 'History Error';
            }
        }

        // 4. Resolve Party by Date
        if (memberData.history) {
            for (const h of memberData.history) {
                const start = h.start ? h.start.split('T')[0] : '0001-01-01';
                const end = h.end ? h.end.split('T')[0] : '9999-12-31';
                if (isoDate >= start && isoDate <= end) {
                    return h.party;
                }
            }
        }

        return 'Unknown';
    }

    isOfficeRole(name) {
        const roles = [
            'THE UNDER-SECRETARY', 'THE PARLIAMENTARY', 'THE SECRETARY OF STATE',
            'THE MINISTER OF', 'THE ATTORNEY-GENERAL', 'THE SOLICITOR-GENERAL',
            'THE LORD ADVOCATE', 'THE FINANCIAL SECRETARY', 'THE PAYMASTER GENERAL'
        ];
        const upper = name.toUpperCase();
        return roles.some(role => upper.startsWith(role));
    }

    async searchAndRankMember(name, date, houseId) {
        // Use SearchHistorical for wider historical coverage as recommended
        let searchUrl = `https://members-api.parliament.uk/api/Members/SearchHistorical`;
        let params = {
            name: name, // lowercase 'name' as required by API
            dateToSearchFor: date,
            take: 20
        };

        try {
            console.log(`      Calling SearchHistorical with: ${JSON.stringify(params)}`);
            let res = await axios.get(searchUrl, { params });
            
            // Fallback to standard Search if SearchHistorical yields nothing or errors
            if (!res.data || !res.data.items || res.data.items.length === 0) {
                console.log(`      SearchHistorical found nothing for "${name}", trying standard Search...`);
                res = await axios.get(`https://members-api.parliament.uk/api/Members/Search`, {
                    params: {
                        Name: name,
                        IsCurrentMember: false,
                        take: 20
                    }
                });
            }

            if (!res.data || !res.data.items || res.data.items.length === 0) {
                // Last ditch: Surname only
                const parts = name.split(' ');
                if (parts.length > 1) {
                    const surname = parts[parts.length - 1];
                    console.log(`      Retrying with surname only: ${surname}`);
                    res = await axios.get(`https://members-api.parliament.uk/api/Members/Search`, {
                        params: { Name: surname, IsCurrentMember: false, take: 20 }
                    });
                }
            }

            if (res.data && res.data.items && res.data.items.length > 0) {
                const candidates = res.data.items.map(i => i.value);
                return this.rankCandidates(candidates, name, date, houseId);
            }
        } catch (e) {
            console.error(`      Search API error: ${e.message}`);
        }
        return null;
    }

    rankCandidates(candidates, searchName, date, houseId) {
        const scored = candidates.map(c => {
            let score = 0;
            const fullTitle = (c.nameFullTitle || '').toLowerCase();
            const displayAs = (c.nameDisplayAs || c.displayAs || '').toLowerCase();
            const searchLower = searchName.toLowerCase();
            const parts = searchLower.split(' ');
            const surname = parts[parts.length - 1].toLowerCase();

            // 1. Exact Name Match (Full title or Display Name)
            if (fullTitle === searchLower || displayAs === searchLower) {
                score += 100;
            }
            
            // 2. Surname Match
            if (displayAs.endsWith(surname) || fullTitle.includes(surname)) {
                score += 50;
            }

            // 3. Forename Match
            if (parts.length > 1 && (displayAs.includes(parts[0]) || fullTitle.includes(parts[0]))) {
                score += 20;
            }

            // 4. Correct House Match
            const latestHouse = c.latestHouseMembership ? c.latestHouseMembership.house : null;
            if (latestHouse === houseId) {
                score += 30; // Increased weight for house match
            }

            return { item: c, score };
        });

        scored.sort((a, b) => b.score - a.score);
        console.log(`      Top 3 candidates for "${searchName}":`, scored.slice(0, 3).map(s => `${s.item.nameDisplayAs} (ID: ${s.item.id}, Score: ${s.score})`));
        
        const best = scored[0].item;
        return { id: best.id, history: null };
    }

    async fetchHistory(memberId) {
        const res = await axios.get(`https://members-api.parliament.uk/api/Members/History`, {
            params: { ids: memberId }
        });
        if (res.data && res.data.length > 0) {
            const histories = res.data[0].value;
            if (histories && histories.partyHistory) {
                return histories.partyHistory.map(h => ({
                    party: h.party.name,
                    start: h.startDate,
                    end: h.endDate
                }));
            }
        }
        return [];
    }

    async resolveChair(dateStr) {
        try {
            const date = new Date(dateStr);
            if (isNaN(date.getTime())) return 'Chair';
            const isoDate = date.toISOString().split('T')[0];
            console.log(`      Resolving chair roles for date: ${isoDate}`);
            const res = await axios.get(`https://members-api.parliament.uk/api/Posts/SpeakerAndDeputies/${isoDate}`);
            if (res.data && res.data.length > 0) {
                const chair = res.data[0];
                if (chair.member && chair.member.value && chair.member.value.latestParty) {
                    return chair.member.value.latestParty.name;
                }
            }
            return 'Chair';
        } catch (e) {
            console.error(`      Chair resolution failed: ${e.message}`);
            return 'Chair';
        }
    }
}

module.exports = MembersAPI;
