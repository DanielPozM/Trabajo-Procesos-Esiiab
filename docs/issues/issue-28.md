---
type: Issue
title: Issue #28 - Nickname visible en la mesa y en las estadísticas
description: Cada cuenta puede elegir un nombre visible, único sin distinguir mayúsculas, que sustituye al nombre derivado del correo en la mesa.
timestamp: 2026-12-31
---

# Issue #28: nickname visible en partida

**Estado:** implementado en la rama `feat/issue-28-nickname`.
**Origen:** [issue #28](https://github.com/DanielPozM/Trabajo-Procesos-Esiiab/issues/28), propuesta de 777alvertooo.

## Problema

El nombre que ve el rival sale de `displayNameFor()` en `src/services/matchmakingService.js`, que toma la parte local del correo (`ana.lopez@…` → «ana lopez»). No hay forma de poner un alias de juego, y el nombre deja ver el correo.

## Solución

- **Validación** (`src/services/userService.js`, `setNickname()`):
  - Se recorta el texto. Debe tener entre 2 y 24 caracteres.
  - Solo letras, números, espacios, `_`, `.` y `-` (`/^[\p{L}\p{N}_. -]+$/u`).
  - Es único sin distinguir mayúsculas. El propio jugador puede repetir su nickname.
  - Errores: `NICKNAME_INVALID` (400) y `NICKNAME_TAKEN` (409).
- **Persistencia**: el campo `nickname` se guarda en el usuario. `publicUser()` ya lo devuelve; no contiene datos internos.
- **API**: `PATCH /api/users/me/nickname` con `{ "nickname": "…" }`, con sesión. Devuelve el usuario público.
- **Mesa**: `MatchmakingService._entryFor()` usa `user.nickname` como `displayName`. Si no hay nickname, sigue el valor de siempre, así que las cuentas antiguas no cambian.
- **Interfaz**: nueva sección «Tu nombre en la mesa» en el panel, con un campo y un botón «Guardar». Muestra los errores con los mensajes de `ERROR_MESSAGES`.

## Límites conocidos

- La comprobación de unicidad lee todos los usuarios (`findAll()`) y no es atómica. Dos peticiones simultáneas con el mismo nickname podrían guardarse las dos. Para una aplicación de este tamaño es suficiente, pero una garantía fuerte exigiría un documento índice o una transacción por nickname.
- El nombre de una partida se copia al entrar en la cola. Si se cambia el nickname durante una partida, esa partida conserva el anterior.

## Verificación

`tests/nickname.test.js`:

- Guarda el nickname recortado y lo devuelve en el perfil.
- Rechaza cadenas vacías, de una letra, de 25 caracteres, con `<` o con `@`.
- Rechaza un nickname ya usado en distinta capitalización.
- Permite a un jugador repetir su nickname.
- La mesa muestra el nickname y, si no existe, el nombre del correo.

`npm test`: 99/99.
