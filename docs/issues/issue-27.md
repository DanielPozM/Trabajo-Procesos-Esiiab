---
type: Issue
title: Issue #27 - Rival que entra en partida al cancelar la búsqueda
description: Si un jugador cancela la búsqueda justo después de emparejarse, el rival queda en una mesa vacía y, al salir, le cuenta como derrota. Se cancela la partida no empezada.
timestamp: 2026-12-31
---

# Issue #27: cancelar la búsqueda deja al rival en una mesa vacía

**Estado:** corregido en la rama `fix/issue-27-cancelar-partida-sin-empezar`.
**Origen:** [issue #27](https://github.com/DanielPozM/Trabajo-Procesos-Esiiab/issues/27), reportada por sdiaz23uclm.

## Problema

Con dos cuentas, el jugador A busca partida y el sistema le empareja con B. A cancela la búsqueda antes de que su pantalla pase a la mesa, para cambiar el color de los dados. B entra en la mesa y puede jugar su turno, pero A nunca responde. Cuando B se sale, la partida cuenta como derrota para B.

## Causa

`MatchmakingService.leave()` solo sacaba al jugador de la cola. La partida ya creada seguía en estado `active` y sin empezar, y B podía abrirla y crear el juego.

## Solución

- **Regla:** una partida es "no empezada" si no tiene juego (`game` nulo) o si su historial de jugadas está vacío (`src/lib/matchState.js`, `isUnstarted()`).
- **Cancelación:** `leave()` llama a `repository.cancelUnstartedMatch(userId)`. Si la partida activa del jugador no ha empezado, pasa a `status: 'cancelled'`. No hay victoria, derrota ni recompensa. Está implementado en el repositorio en memoria y en el de Firestore, donde la comprobación y el cambio van en una transacción.
- **Partidas empezadas:** si ya hay jugadas, `leave()` no cancela nada. Abandonar sigue siendo rendirse.
- **Rival:** `GameService._loadMatch()` lanza `MATCH_CANCELLED` (HTTP `409`). El frontend vuelve al panel y muestra un aviso: la partida se ha cancelado y no cuenta como derrota. Al abandonar una partida cancelada no se muestra alerta.
- **Jugador que cancela:** puede volver a buscar partida. La partida cancelada ya no aparece como activa.

## Verificación

En `tests/matchmaking.test.js`:

- Cancelar tras emparejarse, sin jugadas: la partida queda `cancelled` y el rival recibe `MATCH_CANCELLED`.
- Cancelar con jugadas ya hechas: la partida sigue `active`.
- Tras cancelar, el jugador vuelve a la cola y se empareja con otro.

`npm test`: 90/90.
