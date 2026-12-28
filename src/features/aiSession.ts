import { create } from 'zustand';
import {
  OpenRouterClient,
  OpenRouterJobExtractor,
  OpenRouterSummariser,
} from '../domain/jobs/openRouter';
import { JobExtractionService } from '../domain/jobs/jobExtractionService';
import { JobSummarisationService } from '../domain/jobs/jobSummarisationService';

export const useAiSession = create<{
  apiKey: string;
  setApiKey: (value: string) => void;
}>((set) => ({
  apiKey: '',
  setApiKey: (value) => set({ apiKey: value.trim() }),
}));

export function jobServices(enabled: boolean, apiKey: string, model: string) {
  const client = enabled && apiKey ? new OpenRouterClient(apiKey) : undefined;
  return {
    extraction: new JobExtractionService(
      client ? new OpenRouterJobExtractor(client, model) : undefined,
    ),
    summarisation: new JobSummarisationService(
      client ? new OpenRouterSummariser(client, model) : undefined,
    ),
  };
}
