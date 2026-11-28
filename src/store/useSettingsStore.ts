import { create } from 'zustand';
import type { StoreSettings } from '@/types/pos';

interface SettingsState {
  settings: StoreSettings | null;
  setSettings: (settings: StoreSettings) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: null,
  setSettings: (settings) => set({ settings })
}));
