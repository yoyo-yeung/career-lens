import { create } from 'zustand';

export type Section =
  'dashboard' | 'applications' | 'email' | 'analytics' | 'settings';

interface NavigationState {
  section: Section;
  navigate: (section: Section) => void;
}

export const useNavigation = create<NavigationState>((set) => ({
  section: 'dashboard',
  navigate: (section) => set({ section }),
}));
