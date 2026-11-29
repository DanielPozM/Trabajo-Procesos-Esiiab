import test from 'node:test';
import assert from 'node:assert/strict';

import express from 'express';

import {
    STATS_HISTORY_LIMIT,
    applyMatchResult,
    emptyStats,
    matchResultFor,
    publicStats
} from '../src/lib/playerStats.js';
import { userRoutes } from '../src/api/userRoutes.js';
import { MatchmakingRepository } from '../src/repositories/matchmakingRepository.js';
import { MatchmakingService } from '../src/services/matchmakingService.js';
import { GameService } from '../src/services/gameService.js';
import { UserRepository } from '../src/repositories/userRepository.js';
import { UserService } from '../src/services/userService.js';

const alice = { id: 'alice', email: 'alice@test.com' };
const bob = { id: 'bob', email: 'bob@test.com' };

let clock = 5_000_000;
const now = () => clock;
// Con este aleatorio todos los dados salen 1 y empieza el primer jugador.
const lowRandom = min => min;

function makeUserService(userRepository = new UserRepository()) {
    return new UserService(userRepository, {
        emailService: {
            async sendVerificationEmail() {
                return { delivered: true };
            }
        }
    });
}

async function setup() {
    const userRepository = new UserRepository();
    const userService = makeUserService(userRepository);

    await userRepository.create({ ...alice, active: true, role: 'user' });
    await userRepository.create({ ...bob, active: true, role: 'user' });

    const repository = new MatchmakingRepository({ now, ttlMs: 60_000 });
    const matchmaking = new MatchmakingService(repository, { now });
    const gameService = new GameService(repository, {
        now,
        randomInt: lowRandom,
        rewardRandomInt: () => 99,
        userService
    });

    return { userRepository, userService, matchmaking, gameService };
}

async function newMatch({ matchmaking, userService }) {
    clock += 1000;
    await matchmaking.join(await userService.getUser('alice'));
    const { match } = await matchmaking.join(await userService.getUser('bob'));

    return match;
}

function userById(userId) {
    return [alice, bob].find(user => user.id === String(userId));
}

/**
 * Juega una partida completa haciendo que pierda siempre `loserId`: como
 * todos los dados son 1, apostar por el 2 siempre es mentira.
 */
async function playUntilLoses(gameService, matchId, loserId) {
    let state = await gameService.getState(alice, matchId);

    while (state.status === 'playing') {
        const active = userById(state.turnPlayerId);

        if (state.currentBid) {
            state = await gameService.challenge(active, matchId);
            continue;
        }

        if (active.id === loserId) {
            state = await gameService.placeBid(active, matchId, {
                quantity: 1,
                face: 2
            });
        } else {
            // El ganador abre con una apuesta verdadera y el perdedor acusa.
            state = await gameService.placeBid(active, matchId, {
                quantity: 1,
                face: 1
            });
        }
    }

    return state;
}

// ----------------------------------------
// Lógica pura
// ----------------------------------------

test('un jugador sin partidas tiene todo a cero', () => {
    assert.deepEqual(publicStats(undefined), {
        ...emptyStats(),
        winRate: 0
    });
});

test('las rachas suben con victorias seguidas y se cortan al perder', () => {
    let stats = emptyStats();

    for (const result of ['win', 'win', 'loss', 'win', 'win', 'win', 'loss']) {
        stats = applyMatchResult(stats, { result, at: 'x' });
    }

    assert.equal(stats.played, 7);
    assert.equal(stats.wins, 5);
    assert.equal(stats.losses, 2);
    assert.equal(stats.currentStreak, 0);
    assert.equal(stats.bestStreak, 3);
    assert.equal(publicStats(stats).winRate, 71);
});

test('los abandonos se cuentan aparte sin dejar de ser victoria o derrota', () => {
    const winner = applyMatchResult(emptyStats(), {
        result: 'win',
        forfeit: true
    });
    const loser = applyMatchResult(emptyStats(), {
        result: 'loss',
        forfeit: true
    });

    assert.equal(winner.wins, 1);
    assert.equal(winner.forfeitWins, 1);
    assert.equal(loser.losses, 1);
    assert.equal(loser.forfeitLosses, 1);
});

test('un resultado desconocido se rechaza', () => {
    assert.throws(
        () => applyMatchResult(emptyStats(), { result: 'draw' }),
        /MATCH_RESULT_INVALID/
    );
});

test('datos guardados corruptos se normalizan a contadores válidos', () => {
    const stats = publicStats({ played: '3', wins: -2, losses: 'abc' });

    assert.equal(stats.played, 3);
    assert.equal(stats.wins, 0);
    assert.equal(stats.losses, 0);
});

test('solo hay resultado cuando la partida ha terminado y el jugador estaba', () => {
    const playing = { status: 'playing', dice: { a: [1], b: [1] } };
    const finished = {
        status: 'finished',
        winnerId: 'a',
        dice: { a: [1], b: [] }
    };

    assert.equal(matchResultFor(playing, 'a'), null);
    assert.equal(matchResultFor(finished, 'c'), null);
    assert.deepEqual(matchResultFor(finished, 'a'), {
        result: 'win',
        forfeit: false
    });
    assert.deepEqual(
        matchResultFor({ ...finished, forfeitedBy: 'b' }, 'b'),
        { result: 'loss', forfeit: true }
    );
});

// ----------------------------------------
// Servicio y repositorio
// ----------------------------------------

test('registrar dos veces la misma partida no cuenta doble', async () => {
    const userRepository = new UserRepository();
    const service = makeUserService(userRepository);
    await userRepository.create({ ...alice, active: true });

    const first = await service.recordMatchResult('alice', 'match_1', {
        result: 'win'
    });
    const again = await service.recordMatchResult('alice', 'match_1', {
        result: 'win'
    });

    assert.equal(first.recorded, true);
    assert.equal(again.recorded, false);
    assert.equal((await service.getStats('alice')).played, 1);
});

test('el historial de partidas contadas está acotado', async () => {
    const userRepository = new UserRepository();
    const service = makeUserService(userRepository);
    await userRepository.create({ ...alice, active: true });

    for (let i = 0; i < STATS_HISTORY_LIMIT + 5; i += 1) {
        await service.recordMatchResult('alice', `match_${i}`, {
            result: i % 2 ? 'win' : 'loss'
        });
    }

    const stored = await userRepository.findById('alice');

    assert.equal(
        Object.keys(stored.gameStatsMatches).length,
        STATS_HISTORY_LIMIT
    );
    assert.equal(stored.gameStats.played, STATS_HISTORY_LIMIT + 5);
});

test('el historial interno no se expone en el usuario público', async () => {
    const userRepository = new UserRepository();
    const service = makeUserService(userRepository);
    await userRepository.create({ ...alice, active: true });
    await service.recordMatchResult('alice', 'match_1', { result: 'win' });

    const user = await service.getUser('alice');

    assert.equal(user.gameStatsMatches, undefined);
});

test('estadísticas de un usuario inexistente o resultado inválido', async () => {
    const service = makeUserService();

    await assert.rejects(() => service.getStats('nadie'), /USER_NOT_FOUND/);
    await assert.rejects(
        () => service.recordMatchResult('nadie', 'm', { result: 'win' }),
        /USER_NOT_FOUND/
    );
    await assert.rejects(
        () => service.recordMatchResult('nadie', 'm', { result: 'empate' }),
        /MATCH_RESULT_INVALID/
    );
});

// ----------------------------------------
// Integración con la partida
// ----------------------------------------

test('al terminar una partida se suman victoria y derrota a cada jugador', async () => {
    const ctx = await setup();
    const match = await newMatch(ctx);

    const state = await playUntilLoses(ctx.gameService, match.id, 'bob');

    assert.equal(state.status, 'finished');
    assert.equal(state.winnerId, 'alice');

    const aliceStats = await ctx.userService.getStats('alice');
    const bobStats = await ctx.userService.getStats('bob');

    assert.equal(aliceStats.played, 1);
    assert.equal(aliceStats.wins, 1);
    assert.equal(aliceStats.currentStreak, 1);
    assert.equal(aliceStats.winRate, 100);
    assert.equal(bobStats.played, 1);
    assert.equal(bobStats.losses, 1);
    assert.equal(bobStats.currentStreak, 0);
    assert.equal(bobStats.forfeitLosses, 0);
});

test('consultar varias veces la partida terminada no repite el resultado', async () => {
    const ctx = await setup();
    const match = await newMatch(ctx);

    await playUntilLoses(ctx.gameService, match.id, 'bob');

    // Simula el polling de los dos jugadores y un doble abandono.
    await ctx.gameService.getState(alice, match.id);
    await ctx.gameService.getState(bob, match.id);
    await ctx.gameService.getState(bob, match.id);
    await ctx.gameService.abandon(bob, match.id);

    assert.equal((await ctx.userService.getStats('alice')).played, 1);
    assert.equal((await ctx.userService.getStats('bob')).played, 1);
});

test('abandonar cuenta como derrota por abandono y victoria para el rival', async () => {
    const ctx = await setup();
    const match = await newMatch(ctx);

    await ctx.gameService.getState(alice, match.id);
    await ctx.gameService.abandon(alice, match.id);

    const aliceStats = await ctx.userService.getStats('alice');
    const bobStats = await ctx.userService.getStats('bob');

    assert.equal(aliceStats.losses, 1);
    assert.equal(aliceStats.forfeitLosses, 1);
    assert.equal(bobStats.wins, 1);
    assert.equal(bobStats.forfeitWins, 1);
});

test('varias partidas seguidas acumulan rachas', async () => {
    const ctx = await setup();

    for (const loser of ['bob', 'bob', 'alice', 'bob']) {
        const match = await newMatch(ctx);
        await playUntilLoses(ctx.gameService, match.id, loser);
    }

    const aliceStats = await ctx.userService.getStats('alice');

    assert.equal(aliceStats.played, 4);
    assert.equal(aliceStats.wins, 3);
    assert.equal(aliceStats.losses, 1);
    assert.equal(aliceStats.currentStreak, 1);
    assert.equal(aliceStats.bestStreak, 2);
    assert.equal(aliceStats.winRate, 75);
});

test('si un jugador ha borrado su cuenta el otro conserva su resultado', async () => {
    const ctx = await setup();
    const match = await newMatch(ctx);

    await ctx.gameService.getState(alice, match.id);
    await ctx.userRepository.deleteById('bob');

    const state = await ctx.gameService.abandon(alice, match.id);

    assert.equal(state.status, 'finished');
    assert.equal((await ctx.userService.getStats('alice')).losses, 1);
});

// ----------------------------------------
// Ruta HTTP
// ----------------------------------------

async function withServer(userService, sessionUserId, run) {
    const app = express();

    app.use((req, res, next) => {
        req.session = { userId: sessionUserId };
        next();
    });
    app.use('/api/users', userRoutes(userService));

    const server = await new Promise(resolve => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });

    try {
        const { port } = server.address();
        await run(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
}

test('GET /api/users/me/stats devuelve las estadísticas del usuario', async () => {
    const userRepository = new UserRepository();
    const service = makeUserService(userRepository);
    await userRepository.create({ ...alice, active: true });
    await service.recordMatchResult('alice', 'match_1', { result: 'win' });
    await service.recordMatchResult('alice', 'match_2', { result: 'loss' });

    await withServer(service, 'alice', async baseUrl => {
        const response = await fetch(`${baseUrl}/api/users/me/stats`);
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.played, 2);
        assert.equal(body.wins, 1);
        assert.equal(body.losses, 1);
        assert.equal(body.winRate, 50);
        assert.equal(body.bestStreak, 1);
    });
});

test('GET /api/users/me/stats sin sesión devuelve 401', async () => {
    await withServer(makeUserService(), undefined, async baseUrl => {
        const response = await fetch(`${baseUrl}/api/users/me/stats`);

        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), {
            error: 'UNAUTHENTICATED'
        });
    });
});
