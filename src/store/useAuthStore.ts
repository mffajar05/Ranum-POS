import { create } from 'zustand';
import type { BootstrapInfo, LoginInput, SetupOwnerInput, UserPublic } from '@/types/pos';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useCartStore } from './useCartStore';
import { useSettingsStore } from './useSettingsStore';

interface AuthState {
  currentUser: UserPublic | null;
  bootstrap: BootstrapInfo | null;
  isLoading: boolean;
  isInitialized: boolean;
  initApp: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  setupFirstOwner: (input: SetupOwnerInput) => Promise<UserPublic>;
  login: (input: LoginInput) => Promise<UserPublic>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  currentUser: null,
  bootstrap: null,
  isLoading: false,
  isInitialized: false,

  initApp: async () => {
    set({ isLoading: true });
    try {
      const api = getPosApi();
      const [bootRes, userRes] = await Promise.all([
        api.getBootstrapInfo(),
        api.getCurrentUser()
      ]);
      const bootstrap = unwrapResult(bootRes);
      const currentUser = unwrapResult(userRes);
      useSettingsStore.getState().setSettings(bootstrap.storeSettings);
      set({
        bootstrap,
        currentUser,
        isInitialized: true,
        isLoading: false
      });
    } catch {
      set({ isInitialized: true, isLoading: false });
    }
  },

  refreshBootstrap: async () => {
    const api = getPosApi();
    const bootstrap = unwrapResult(await api.getBootstrapInfo());
    useSettingsStore.getState().setSettings(bootstrap.storeSettings);
    set({ bootstrap });
  },

  setupFirstOwner: async (input) => {
    set({ isLoading: true });
    try {
      const api = getPosApi();
      const owner = unwrapResult(await api.setupFirstOwner(input));
      const bootstrap = unwrapResult(await api.getBootstrapInfo());
      useSettingsStore.getState().setSettings(bootstrap.storeSettings);
      set({ currentUser: owner, bootstrap, isLoading: false });
      return owner;
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  login: async (input) => {
    set({ isLoading: true });
    try {
      const api = getPosApi();
      const user = unwrapResult(await api.login(input));
      const bootstrap = unwrapResult(await api.getBootstrapInfo());
      useSettingsStore.getState().setSettings(bootstrap.storeSettings);
      set({ currentUser: user, bootstrap, isLoading: false });
      return user;
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      const api = getPosApi();
      unwrapResult(await api.logout());
      useCartStore.getState().clearCart();
      const bootstrap = unwrapResult(await api.getBootstrapInfo());
      useSettingsStore.getState().setSettings(bootstrap.storeSettings);
      set({ currentUser: null, bootstrap, isLoading: false });
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  }
}));
