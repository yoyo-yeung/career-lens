import { create } from 'zustand';
import { JobExtractionService } from '../domain/jobs/jobExtractionService';
import { JobSummarisationService } from '../domain/jobs/jobSummarisationService';

export const useAiSession = create<{
  apiKey: string;
  setApiKey: (value: string) => void;
}>((set) => ({
  apiKey: '',
  setApiKey: (value) => set({ apiKey: value.trim() }),
}));

export async function jobServices(
  enabled: boolean,
  apiKey: string,
  model: string,
) {
  if (enabled && apiKey) {
    const { OpenRouterClient, OpenRouterJobExtractor, OpenRouterSummariser } =
      await import('../domain/jobs/openRouter');
    const client = new OpenRouterClient(apiKey);
    return {
      extraction: new JobExtractionService(
        new OpenRouterJobExtractor(client, model),
      ),
      summarisation: new JobSummarisationService(
        new OpenRouterSummariser(client, model),
      ),
    };
  }
  return {
    extraction: new JobExtractionService(),
    summarisation: new JobSummarisationService(),
  };
}
