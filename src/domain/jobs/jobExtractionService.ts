import {
  explicitExtraction,
  mergeExtraction,
  type Capture,
  type Extraction,
} from './source';
import {
  RuleBasedJobExtractor,
  StructuredMetadataExtractor,
  type JobExtractor,
} from './localExtractors';

export type ExtractionOptions = { aiEnabled: boolean; useAI: boolean };
export function processingError(error: unknown) {
  // Never surface arbitrary provider response text or credentials.
  if (
    error instanceof Error &&
    /^(OpenRouter |Selected model |Configure a session |Advertisement is too long|No advertisement text|Use the job advertisement|AI summary contained)/.test(
      error.message,
    )
  )
    return error.message;
  return 'AI processing unavailable or returned invalid data.';
}
export class JobExtractionService {
  constructor(
    private ai?: JobExtractor,
    private structured: JobExtractor = new StructuredMetadataExtractor(),
    private rules: JobExtractor = new RuleBasedJobExtractor(),
  ) {}

  async extract(
    capture: Capture,
    options: ExtractionOptions,
    signal?: AbortSignal,
  ): Promise<Extraction> {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const result = explicitExtraction(capture.explicit);
    mergeExtraction(result, await this.structured.extract(capture, signal));
    mergeExtraction(result, await this.rules.extract(capture, signal));
    if (options.useAI) {
      if (!options.aiEnabled || !this.ai)
        result.warnings.push(
          'AI extraction unavailable. Local extraction used.',
        );
      else if (capture.originalDescription?.trim()) {
        try {
          mergeExtraction(result, await this.ai.extract(capture, signal));
        } catch (error) {
          if (signal?.aborted)
            throw new DOMException('Cancelled', 'AbortError');
          result.warnings.push(
            processingError(error) + ' Local extraction retained.',
          );
        }
      }
    }
    return result;
  }
}
