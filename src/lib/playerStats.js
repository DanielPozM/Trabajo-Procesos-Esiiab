/**
 * Estadísticas de partidas de un jugador.
 *
 * Son funciones puras: los repositorios las usan dentro de su propia
 * operación atómica (síncrona en memoria, transacción en Firestore) para que
 * registrar el resultado de una partida sea idempotente por `matchId`.
 */

export const MATCH_RESULTS = Object.freeze(['win', 'loss']);
export const STATS_HISTORY_LIMIT = 50;

export function emptyStats() {
    return {
        played: 0,
        wins: 0,
        losses: 0,
        forfeitWins: 0,
        forfeitLosses: 0,
        currentStreak: 0,
        bestStreak: 0,
        lastPlayedAt: null
    };
}

function counter(value) {
    const number = Number(value);

    return Number.isInteger(number) && number > 0 ? number : 0;
}

/**
 * Normaliza lo que haya guardado (puede faltar o venir de datos antiguos)
 * para trabajar siempre con contadores enteros no negativos.
 */
export function normalizeStats(stats) {
    const base = emptyStats();

    if (!stats || typeof stats !== 'object') {
        return base;
    }

    return {
        played: counter(stats.played),
        wins: counter(stats.wins),
        losses: counter(stats.losses),
        forfeitWins: counter(stats.forfeitWins),
        forfeitLosses: counter(stats.forfeitLosses),
        currentStreak: counter(stats.currentStreak),
        bestStreak: counter(stats.bestStreak),
        lastPlayedAt: stats.lastPlayedAt || null
    };
}

/**
 * Resultado de una partida terminada desde el punto de vista de un jugador.
 * Devuelve `null` si la partida no ha terminado o el jugador no estaba en
 * ella.
 */
export function matchResultFor(game, userId) {
    if (game?.status !== 'finished' || !game.winnerId) {
        return null;
    }

    const player = String(userId);
    const playerIds = Object.keys(game.dice || {}).map(String);

    if (!playerIds.includes(player)) {
        return null;
    }

    return {
        result: String(game.winnerId) === player ? 'win' : 'loss',
        forfeit: Boolean(game.forfeitedBy)
    };
}

/**
 * Suma el resultado de una partida a las estadísticas. La racha cuenta
 * victorias seguidas y se reinicia con cualquier derrota.
 */
export function applyMatchResult(stats, { result, forfeit = false, at } = {}) {
    if (!MATCH_RESULTS.includes(result)) {
        throw new Error('MATCH_RESULT_INVALID');
    }

    const next = normalizeStats(stats);
    const isWin = result === 'win';

    next.played += 1;
    next.lastPlayedAt = at || new Date().toISOString();

    if (isWin) {
        next.wins += 1;
        next.currentStreak += 1;
        next.bestStreak = Math.max(next.bestStreak, next.currentStreak);

        if (forfeit) next.forfeitWins += 1;
    } else {
        next.losses += 1;
        next.currentStreak = 0;

        if (forfeit) next.forfeitLosses += 1;
    }

    return next;
}

/**
 * Mantiene solo las últimas partidas registradas para que el documento del
 * usuario no crezca sin límite.
 */
export function capStatsHistory(history) {
    const entries = Object.entries(history || {});

    if (entries.length <= STATS_HISTORY_LIMIT) {
        return history || {};
    }

    return Object.fromEntries(
        entries.slice(entries.length - STATS_HISTORY_LIMIT)
    );
}

/**
 * Lógica común a los repositorios: dado el usuario guardado, calcula el
 * parche a aplicar o indica que la partida ya estaba contada.
 */
export function recordMatchInUser(user, matchId, { result, forfeit, at }) {
    const key = String(matchId);
    const history = { ...(user?.gameStatsMatches || {}) };

    if (history[key]) {
        return {
            recorded: false,
            stats: normalizeStats(user?.gameStats),
            patch: null
        };
    }

    const timestamp = at || new Date().toISOString();
    const stats = applyMatchResult(user?.gameStats, {
        result,
        forfeit,
        at: timestamp
    });

    history[key] = {
        result,
        forfeit: Boolean(forfeit),
        at: timestamp
    };

    return {
        recorded: true,
        stats,
        patch: {
            gameStats: stats,
            gameStatsMatches: capStatsHistory(history)
        }
    };
}

/**
 * Vista para el cliente, con el porcentaje de victorias ya calculado
 * (entero de 0 a 100).
 */
export function publicStats(stats) {
    const normalized = normalizeStats(stats);

    return {
        ...normalized,
        winRate: normalized.played
            ? Math.round((normalized.wins / normalized.played) * 100)
            : 0
    };
}
