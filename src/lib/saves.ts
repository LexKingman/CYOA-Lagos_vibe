import type { GameState } from "../engine/types";

export interface SaveRecord {
  id: string;
  name: string;
  state: GameState;
  updatedAt: number;
  nodeTitle: string;
  actTitle: string;
}

/** The one save the reader gets. Replaced by a newer one, never multiplied. */
const SAVE = "lantern.save";
const PREFS = "lantern.prefs";
const VATAR_THEME = "lantern.vatar-theme";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadSave = () => read<SaveRecord>(SAVE);
export const saveGame = (record: SaveRecord) => write(SAVE, record);

export function clearSave() {
  try {
    localStorage.removeItem(SAVE);
  } catch {
    /* ignore */
  }
}

export interface Prefs {
  /** Only meaningful when the reader has privileges; free readers are always "system". */
  theme: "light" | "dark" | "system" | "cia";
  reduceMotion: boolean;
}

export const loadPrefs = (): Prefs => read<Prefs>(PREFS) ?? { theme: "dark", reduceMotion: false };
export const savePrefs = (p: Prefs) => write(PREFS, p);

export type ReaderTheme = Prefs["theme"];
export const loadVatarTheme = (): ReaderTheme | null => read<ReaderTheme>(VATAR_THEME);
export const saveVatarTheme = (theme: ReaderTheme | null) => {
  try {
    if (theme === null) localStorage.removeItem(VATAR_THEME);
    else write(VATAR_THEME, theme);
  } catch {
    /* ignore */
  }
};
