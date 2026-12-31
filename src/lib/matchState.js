/**
 * Una partida sin jugadas todavía: aún no se ha abierto la mesa o nadie ha
 * apostado. Si uno de los jugadores se va en este punto, la partida se cancela
 * sin dar victoria ni derrota a nadie.
 */
export function isUnstarted(match) {
    return !match.game || (match.game.history || []).length === 0;
}
