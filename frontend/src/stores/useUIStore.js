import { create } from 'zustand';
import { localDateStr } from '../utils/formatters';

export const useUIStore = create((set) => ({
  isCommandPaletteOpen: false,
  openCommandPalette: () => set({ isCommandPaletteOpen: true }),
  closeCommandPalette: () => set({ isCommandPaletteOpen: false }),
  toggleCommandPalette: () => set((state) => ({ isCommandPaletteOpen: !state.isCommandPaletteOpen })),

  isSidebarCollapsed: false,
  toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ isSidebarCollapsed: collapsed }),

  // Tape chart and date preferences
  tapeChartStartDate: localDateStr(),
  setTapeChartStartDate: (date) => set({ tapeChartStartDate: date }),

  // Quick search query for command palette
  commandQuery: '',
  setCommandQuery: (query) => set({ commandQuery: query }),
}));

