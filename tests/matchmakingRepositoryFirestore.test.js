import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchmakingRepositoryFirestore } from '../src/repositories/matchmakingRepositoryFirestore.js';

function fakeFirestore(matches) {
    const queryFor = (filters = [], max = Infinity) => ({
        where: (field, op, value) =>
            queryFor([...filters, { field, op, value }], max),
        limit: n => queryFor(filters, n),
        get: async () => {
            const docs = matches
                .filter(match =>
                    filters.every(({ field, op, value }) =>
                        op === 'array-contains'
                            ? (match[field] || []).includes(value)
                            : match[field] === value
                    )
                )
                .slice(0, max)
                .map(match => ({ id: match.id, data: () => match }));

            return { docs };
        }
    });

    return {
        collection: () => ({
            doc: () => ({
                get: async () => ({ exists: false })
            }),
            ...queryFor()
        }),
        runTransaction: fn =>
            fn({
                get: async () => ({ exists: false }),
                set() {}
            })
    };
}

function finishedMatches(count) {
    return Array.from({ length: count }, (_, index) => ({
        id: `finished_${index}`,
        status: 'finished',
        playerIds: ['ana', 'otro'],
        game: { status: 'finished' }
    }));
}

const activeMatch = {
    id: 'active',
    status: 'active',
    playerIds: ['ana', 'bob'],
    game: null
};

test('encuentra la partida activa aunque el jugador tenga 10 o más terminadas', async () => {
    for (const finished of [9, 10, 20]) {
        const client = fakeFirestore([...finishedMatches(finished), activeMatch]);
        const repository = new MatchmakingRepositoryFirestore({ client });

        const result = await repository.getStatus('ana');

        assert.equal(result.status, 'matched', `con ${finished} terminadas`);
        assert.equal(result.match.id, 'active');
    }
});

test('un jugador sin partida activa queda en idle', async () => {
    const client = fakeFirestore(finishedMatches(12));
    const repository = new MatchmakingRepositoryFirestore({ client });

    const result = await repository.getStatus('ana');

    assert.equal(result.status, 'idle');
});
