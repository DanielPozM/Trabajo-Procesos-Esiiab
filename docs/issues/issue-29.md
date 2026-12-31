---
type: Issue
title: Issue #29 - Partida activa no encontrada con 10 o más partidas jugadas
description: Bug del emparejamiento en Firestore. La consulta de la partida activa tomaba solo 10 partidas sin filtrar por estado y podía dejar fuera la activa.
timestamp: 2026-12-31
---

# Issue #29: jugador con 10 o más partidas no entra en su partida

**Estado:** corregido en la rama `fix/issue-29-partidas-activas-limite`.
**Origen:** [issue #29](https://github.com/DanielPozM/Trabajo-Procesos-Esiiab/issues/29), reportada por JoseJavierML.

## Problema

`MatchmakingRepositoryFirestore._findActiveMatch()` pedía las 10 primeras partidas del jugador con `.limit(10)` y después buscaba en ellas la que estaba activa. La consulta no filtraba por estado, así que Firestore devolvía 10 partidas terminadas (ordenadas por id de documento, que es aleatorio) y la activa quedaba fuera. `getStatus()` respondía `idle`, y el cliente volvía a llamar a `join`, con lo que el jugador entraba otra vez en la cola.

## Causa

La consulta no filtraba por `status`. El repositorio en memoria no tenía el problema porque recorre todas las partidas sin límite, por eso las pruebas no lo detectaban.

## Solución

- `src/repositories/matchmakingRepositoryFirestore.js`: la consulta añade `.where('status', '==', 'active')` antes de `.limit(10)`.
- Con el filtro, la partida activa siempre entra en las 10 devueltas, aunque el jugador tenga muchas partidas terminadas.

## Requisito de Firestore

La combinación de `playerIds array-contains` con `status ==` necesita un índice compuesto en la colección de partidas (`matches` por defecto, o `MATCHES_COLLECTION`). Si no existe, Firestore devuelve un error con el enlace para crearlo.

## Verificación

- `tests/matchmakingRepositoryFirestore.test.js`: cliente Firestore simulado con varios `where`. Con 9, 10 y 20 partidas terminadas, el jugador recibe `matched`. Un jugador sin partida activa recibe `idle`.
- Sin el cambio, el caso de 10 partidas falla. Con el cambio, `npm test` pasa 87/87.
