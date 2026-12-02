import fs from 'fs';
import path from 'path';

import {
  BASE_DICE_COLOR,
  capRewardHistory,
  normalizeDiceColors
} from '../lib/diceColors.js';
import { recordMatchInUser } from '../lib/playerStats.js';

// By default use in-memory storage unless DB_FILE is provided.
const DEFAULT_DB_FILE = process.env.DB_FILE ?? ':memory:';

function ensureDirForFile(file) {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export class UserRepository {
  constructor(dbFile = DEFAULT_DB_FILE) {
    this.dbFile = dbFile || DEFAULT_DB_FILE;
    this.inMemory = process.env.NODE_ENV === 'test' || this.dbFile === ':memory:';
    if (!this.inMemory) {
      ensureDirForFile(this.dbFile);
    }
    if (this.inMemory) {
      this.nextId = 1;
      this.users = new Map();
    } else {
      this._load();
    }
  }

  _load() {
    try {
      const raw = fs.existsSync(this.dbFile) ? fs.readFileSync(this.dbFile, 'utf8') : '';
      const parsed = raw ? JSON.parse(raw) : { nextId: 1, users: {} };
      this.nextId = parsed.nextId ?? 1;
      this.users = new Map(Object.entries(parsed.users ?? {}));
    } catch (e) {
      // on corruption, start fresh but do not crash
      this.nextId = 1;
      this.users = new Map();
    }
  }

  _persist() {
    if (this.inMemory) return;
    const data = { nextId: this.nextId, users: Object.fromEntries(this.users) };
    fs.writeFileSync(this.dbFile, JSON.stringify(data, null, 2), 'utf8');
  }

  create(user) {
    // prevent duplicate by email
    if (user && user.email) {
      const existing = this.findByEmail(user.email);
      if (existing) return existing;
    }
    const stored = {
      id: String(this.nextId++),
      ...user
    };
    if (user?.email) {
      stored.emailLower = String(user.email).toLowerCase();
    }
    this.users.set(stored.id, stored);
    this._persist();
    return stored;
  }

  updateById(id, patch) {
    const key = String(id);
    const existing = this.users.get(key);
    if (!existing) return null;
    const updated = { ...existing, ...patch, id: existing.id };
    if (patch?.email) {
      updated.emailLower = String(patch.email).toLowerCase();
    }
    this.users.set(key, updated);
    this._persist();
    return updated;
  }

  findByVerificationTokenHash(tokenHash) {
    if (!tokenHash) return null;
    return (
      this.findAll().find(
        u => u.emailVerificationTokenHash === tokenHash
      ) ?? null
    );
  }

  findAll() {
    return [...this.users.values()];
  }

  findById(id) {
    return this.users.get(String(id)) ?? null;
  }

  findByEmail(email) {
    if (!email) return null;
    return this.findAll().find(u => String(u.email || '').toLowerCase() === email.toLowerCase()) ?? null;
  }

  /**
   * Concede el premio de una partida de forma idempotente. En memoria la
   * operación es síncrona, así que dos peticiones no pueden duplicar el
   * desbloqueo.
   */
  async claimDiceReward(userId, matchId, colorId) {
    const key = String(userId);
    const existing = this.users.get(key);

    if (!existing) throw new Error('USER_NOT_FOUND');

    const rewards = { ...(existing.diceRewards || {}) };
    const previous = rewards[String(matchId)];

    if (previous) {
      return {
        awarded: false,
        colorId: previous.colorId ?? null,
        isNew: Boolean(previous.isNew),
        user: existing
      };
    }

    const unlocked = normalizeDiceColors(existing.diceColors);
    const isNew = Boolean(colorId) && !unlocked.includes(colorId);
    const diceColors = isNew ? [...unlocked, colorId] : unlocked;

    rewards[String(matchId)] = {
      colorId: colorId ?? null,
      isNew,
      at: new Date().toISOString()
    };

    const updated = {
      ...existing,
      diceColors,
      diceRewards: capRewardHistory(rewards),
      selectedDiceColor: existing.selectedDiceColor || BASE_DICE_COLOR
    };

    this.users.set(key, updated);
    this._persist();

    return {
      awarded: true,
      colorId: colorId ?? null,
      isNew,
      user: updated
    };
  }

  /**
   * Suma el resultado de una partida a las estadísticas del jugador, una
   * sola vez por partida. Igual que el premio, en memoria es síncrono y no
   * puede contarse dos veces.
   */
  async recordMatchResult(userId, matchId, outcome) {
    const key = String(userId);
    const existing = this.users.get(key);

    if (!existing) throw new Error('USER_NOT_FOUND');

    const { recorded, stats, patch } = recordMatchInUser(
      existing,
      matchId,
      outcome
    );

    if (recorded) {
      this.users.set(key, { ...existing, ...patch });
      this._persist();
    }

    return { recorded, stats };
  }

  deleteById(id) {
    const ok = this.users.delete(String(id));
    if (ok) this._persist();
    return ok;
  }
}
