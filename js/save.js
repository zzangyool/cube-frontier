'use strict';
// ===== World saves (localStorage) + settings =====

const SAVE_INDEX = 'cubefrontier.worlds';
const SAVE_PREFIX = 'cubefrontier.world.';
const SETTINGS_KEY = 'cubefrontier.settings';

const SaveManager = {
  list() {
    try {
      const arr = JSON.parse(localStorage.getItem(SAVE_INDEX) || '[]');
      return arr.filter(w => localStorage.getItem(SAVE_PREFIX + w.id) !== null)
        .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0));
    } catch (e) { return []; }
  },

  writeIndex(list) { try { localStorage.setItem(SAVE_INDEX, JSON.stringify(list)); } catch (e) { console.warn('save index failed', e); } },

  save(data) {
    const meta = { id: data.id, name: data.name, mode: data.mode, seed: data.seed, seedText: data.seedText, created: data.created, lastPlayed: Date.now() };
    data.lastPlayed = meta.lastPlayed;
    const json = JSON.stringify(data);
    try {
      localStorage.setItem(SAVE_PREFIX + data.id, json);
    } catch (e) {
      console.error('save failed', e);
      return { ok: false, error: '저장 공간이 부족합니다' };
    }
    const list = this.list().filter(w => w.id !== data.id);
    list.push(meta);
    this.writeIndex(list);
    return { ok: true, bytes: json.length };
  },

  load(id) {
    try {
      const s = localStorage.getItem(SAVE_PREFIX + id);
      return s ? JSON.parse(s) : null;
    } catch (e) { console.error(e); return null; }
  },

  remove(id) {
    try { localStorage.removeItem(SAVE_PREFIX + id); } catch (e) { /* storage unavailable */ }
    this.writeIndex(this.list().filter(w => w.id !== id));
  },

  newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },

  loadSettings() {
    const def = { renderDist: 6, sensitivity: 1, fov: 75, sfx: 0.8, music: 0.5, musicOn: true, clouds: true, showFps: false, difficulty: 2 };
    try { return Object.assign(def, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); }
    catch (e) { return def; }
  },
  saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } },
};
