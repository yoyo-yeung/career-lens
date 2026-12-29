import { create } from 'zustand';
import type { ApplicationQueue } from '../domain/productivity';

export type Section =
  'dashboard' | 'applications' | 'email' | 'analytics' | 'settings';
export type ApplicationIntent = {
  queue?: ApplicationQueue;
  id?: string;
  action?: 'new' | 'search';
  includeFictional?: boolean;
};
interface NavigationState {
  section: Section;
  applicationIntent: ApplicationIntent | undefined;
  emailIntent: string | undefined;
  includeFictionalExamples: boolean;
  setIncludeFictionalExamples: (include: boolean) => void;
  navigate: (section: Section) => void;
  openApplications: (intent: ApplicationIntent) => void;
  clearApplicationIntent: () => void;
  openEmail: (id: string) => void;
  clearEmailIntent: () => void;
}
export const useNavigation = create<NavigationState>((set) => ({
  section: 'dashboard',
  applicationIntent: undefined,
  emailIntent: undefined,
  includeFictionalExamples: false,
  setIncludeFictionalExamples: (includeFictionalExamples) =>
    set({ includeFictionalExamples }),
  navigate: (section) =>
    set({ section, applicationIntent: undefined, emailIntent: undefined }),
  openApplications: (intent) =>
    set({
      section: 'applications',
      applicationIntent: intent,
      emailIntent: undefined,
    }),
  clearApplicationIntent: () => set({ applicationIntent: undefined }),
  openEmail: (id) =>
    set({ section: 'email', emailIntent: id, applicationIntent: undefined }),
  clearEmailIntent: () => set({ emailIntent: undefined }),
}));
