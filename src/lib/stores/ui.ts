import { create } from 'zustand';

/** Client/UI state only — server state lives in TanStack Query. */
interface UiState {
  sidebarOpen: boolean; // mobile drawer
  setSidebarOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarOpen: false,
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
}));
