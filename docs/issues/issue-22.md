---
type: Issue
title: Issue #22 - Registro con contraseña numérica o en array devuelve 500
description: Una contraseña que no es texto pasaba la validación de longitud y bcrypt fallaba con un error interno. Se valida el tipo antes de la longitud y se devuelve 400.
timestamp: 2026-12-31
---

# Issue #22: contraseña no textual devuelve 500

**Estado:** corregido por el PR [#26](https://github.com/DanielPozM/Trabajo-Procesos-Esiiab/pull/26) (rama `fix/validar-tipo-password`, de luisCebsoo). Pendiente de fusionar.
**Origen:** [issue #22](https://github.com/DanielPozM/Trabajo-Procesos-Esiiab/issues/22), reportada por anitathecheetah.

## Problema

`POST /api/auth/register` con `password: 12345678` (número) o con un array de 8 a 72 elementos devolvía `500 {"error":"INTERNAL_ERROR"}` en lugar de un `400`.

## Causa

`UserService.register()` comprobaba `!password || password.length < MIN_PASSWORD_LENGTH`. Con un número, `length` es `undefined` y la comparación da `false`, así que la validación pasaba. Con un array de la longitud adecuada, también. Después `bcrypt.hash()` lanzaba `Illegal arguments: number, number`, que `sendError` no reconoce y convierte en `500`.

## Solución (PR #26)

- `register()` comprueba `typeof password !== 'string'` antes de la longitud y lanza `PASSWORD_INVALID` (`400`).
- `authenticate()` hace la misma comprobación y devuelve `INVALID_CREDENTIALS` (`401`) en lugar de un error interno.
- `src/api/httpErrors.js` registra `PASSWORD_INVALID: 400`. `public/js/app.js` muestra su mensaje.

## Verificación

- Con el PR #26 fusionado sobre `main`, `npm test` pasa 96/96 (incluidas las 2 pruebas del PR, que cubren registro y login con contraseñas numéricas, en array, en objeto y `null`).
- Reproducción directa con `UserService.register()`:
  - `12345678` → `PASSWORD_INVALID` (antes: `Illegal arguments: number, number`).
  - `['a','b','c','d','e','f','g','h']` → `PASSWORD_INVALID` (antes: `Illegal arguments: object, number`).
- La fusión con el `main` actual no tiene conflictos.

## Alcance revisado

Los únicos puntos donde la contraseña llega del usuario son el registro y el login, y ambos quedan cubiertos por el PR. El hash del administrador inicial sale de una variable de entorno, no de la API.
