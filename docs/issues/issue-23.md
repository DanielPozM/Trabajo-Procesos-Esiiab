---
type: Issue
title: Issue #23 - Tiempo límite por turno
description: Si un rival cierra la pestaña, la partida se queda bloqueada. Se añade un tiempo límite por turno tras el que el jugador que espera puede reclamar la victoria.
timestamp: 2026-12-31
---

# Issue #23: tiempo límite por turno

**Estado:** implementado en la rama `feat/issue-23-tiempo-limite-turno`.
**Origen:** [issue #23](https://github.com/DanielPozM/Trabajo-Procesos-Esiiab/issues/23), propuesta de VelaElDios.

## Problema

La partida solo avanza cuando actúa el jugador del turno (`bids`, `challenge` o `abandon`). Si el rival cierra la pestaña, la partida queda en `playing` para siempre. El jugador que espera solo puede salir con «abandonar», y entonces pierde él.

## Solución

- **Motor** (`src/services/liarsDice.js`): `applyTimeout(game, claimerId, { now, timeoutMs })`.
  - Si el que reclama tiene el turno, lanza `CANNOT_CLAIM_TIMEOUT`.
  - Si no han pasado `timeoutMs` desde `updatedAt` (la última jugada), lanza `TIMEOUT_NOT_REACHED`.
  - Si se cumple, reutiliza `applyForfeit` con el jugador inactivo: gana quien esperaba y se le conceden la recompensa y las estadísticas, como en un abandono.
  - Si la partida ya ha terminado, devuelve el mismo estado (idempotente).
- **Configuración** (`src/config.js`): `TURN_TIMEOUT_SECONDS`, 60 por defecto. Se documenta en `.env.example` y en el README.
- **Servicio** (`src/services/gameService.js`):
  - `claimTimeout(user, matchId)` usa `_mutate`, así que sigue el control de versiones.
  - La vista de la partida añade `turnDeadline` (ISO) y `canClaimTimeout`, que indica si el jugador que espera ya puede reclamar.
- **API**: `POST /api/matches/:id/timeout`, con sesión. Códigos `TIMEOUT_NOT_REACHED` y `CANNOT_CLAIM_TIMEOUT` (409).
- **Interfaz** (`public/index.html`, `public/js/app.js`): en la mesa, cuando toca al rival aparece una cuenta atrás y el botón «Reclamar victoria», que se activa al llegar el tiempo límite. La cuenta atrás se actualiza en cada consulta de la partida, así que su precisión es la del intervalo de sondeo.

## Verificación

- `tests/liarsDice.test.js`: antes del límite falla con `TIMEOUT_NOT_REACHED`; después, gana el que espera; quien tiene el turno no puede reclamar; una partida terminada no cambia.
- `tests/matchmaking.test.js`: integración con `GameService`. La vista muestra el plazo y `canClaimTimeout` cambia a `true` al cumplirse; la reclamación termina la partida con el ganador correcto.

`npm test`: 94/94.

## Límites

- Con la pestaña cerrada no hay cuenta atrás en pantalla. El tiempo se cuenta desde la última jugada del servidor, no desde que el rival se fue.
- La cuenta atrás sigue el intervalo de sondeo de la mesa, no un temporizador continuo.
