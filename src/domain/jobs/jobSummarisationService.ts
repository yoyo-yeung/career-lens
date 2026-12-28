import type { SummaryMode } from './captureSchema';
import { advertisementText, type ExtractedFields } from './source';
import { processingError } from './jobExtractionService';

export type SummaryResult = {
  summary?: string;
  method?: 'local' | 'ai';
  warnings: string[];
};
export interface AiSummariser {
  summarise(raw: string, signal?: AbortSignal): Promise<string>;
}

export function localSummary(raw: string, fields: ExtractedFields = {}) {
  const source = advertisementText(raw);
  const paragraphs = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const relevant = paragraphs.filter((line) =>
    /responsibilit|requirements?|skills?|experience|salary|employment|location|hybrid|remote|role|position|职责|要求|技能|经验|薪资|地点|岗位/i.test(
      line,
    ),
  );
  const passages = [...new Set([...relevant, ...paragraphs])]
    .filter((line) => line.length <= 500)
    .slice(0, 7);
  if (passages.length) return passages.map((line) => '• ' + line).join('\n');
  const details = [
    ['Company', fields.company],
    ['Role', fields.jobTitle],
    ['Location', fields.location],
    ['Working arrangement', fields.workingArrangement],
    ['Employment', fields.employmentType],
    ['Required skills', fields.requiredSkills?.join(', ')],
    ['Desirable skills', fields.desirableSkills?.join(', ')],
  ].flatMap(([label, value]) => (value ? [label + ': ' + value] : []));
  return details.length ? details.join('\n') : undefined;
}
export class JobSummarisationService {
  constructor(private ai?: AiSummariser) {}
  async summarise(
    raw: string,
    fields: ExtractedFields,
    mode: SummaryMode,
    aiEnabled: boolean,
    signal?: AbortSignal,
  ): Promise<SummaryResult> {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (mode === 'disabled') return { warnings: [] };
    const warnings: string[] = [];
    if (mode === 'ai') {
      if (aiEnabled && this.ai && raw.trim()) {
        try {
          return {
            summary: await this.ai.summarise(raw, signal),
            method: 'ai',
            warnings,
          };
        } catch (error) {
          if (signal?.aborted)
            throw new DOMException('Cancelled', 'AbortError');
          warnings.push(processingError(error) + ' Local summary used.');
        }
      } else warnings.push('AI summarisation unavailable. Local summary used.');
    }
    const summary = localSummary(raw, fields);
    return summary
      ? { summary, method: 'local', warnings }
      : {
          warnings: [...warnings, 'No source passages available to summarise.'],
        };
  }
}
