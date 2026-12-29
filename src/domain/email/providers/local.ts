import type { EmailMessageInput } from '../models';
import { emailFixtures } from '../fixtures';
import {
  checkCancelled,
  type EmailProvider,
  type ConnectionStatus,
  type SyncRequest,
} from './types';

export class ManualEmailProvider implements EmailProvider {
  readonly id: 'manual' | 'demo' = 'manual';
  status: ConnectionStatus = 'disconnected';
  readonly accountKey = undefined;
  constructor(private messages: EmailMessageInput[] = []) {}
  async connect() {
    this.status = 'connected';
  }
  async disconnect() {
    this.status = 'disconnected';
    this.messages = [];
  }
  async fetchRelevantMessages({ signal, onMessage }: SyncRequest) {
    if (this.status !== 'connected')
      throw new Error('Connect the local provider first.');
    for (const message of this.messages) {
      checkCancelled(signal);
      await onMessage(message);
    }
    return undefined;
  }
}
export class DemoEmailProvider extends ManualEmailProvider {
  override readonly id = 'demo' as const;
  constructor(messages = emailFixtures.map((fixture) => fixture.message)) {
    super(messages);
  }
}
