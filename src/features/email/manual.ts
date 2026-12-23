import {
  hashText,
  type EmailProvider,
  type EmailMessage,
  type EmailWindow,
  type EmailKind,
  type ConnectionStatus,
} from "../../domain/email";
import { textBody } from "./provider-utils";
export class ManualEmailProvider implements EmailProvider {
  readonly kind: EmailKind = "manual";
  readonly accountKey = "local";
  private connected = false;
  private messages: EmailMessage[] = [];
  status(): ConnectionStatus {
    return this.connected ? "connected" : "disconnected";
  }
  async connect() {
    this.connected = true;
  }
  async disconnect() {
    this.connected = false;
    this.messages = [];
  }
  async folders() {
    return [];
  }
  async add(input: {
    sender: string;
    subject: string;
    body: string;
    receivedAt?: string;
  }) {
    const body = textBody(input.body, /<[a-z][\s\S]*>/i.test(input.body));
    const id = await hashText(
      JSON.stringify([input.sender.trim(), input.subject.trim(), body.trim()]),
    );
    this.messages.push({
      provider: this.kind,
      accountKey: this.accountKey,
      id,
      sender: input.sender,
      subject: input.subject,
      body,
      receivedAt: input.receivedAt,
    });
  }
  async *fetchMessages(_window: EmailWindow, signal: AbortSignal) {
    signal.throwIfAborted();
    yield this.messages;
    this.messages = [];
  }
}
export class DemoEmailProvider extends ManualEmailProvider {
  readonly kind = "demo" as const;
  async connect() {
    await super.connect();
    await this.add({
      sender: "recruitment@example.invalid",
      subject: "Interview invitation — Product Designer at Linear",
      body: "We would like to invite you to an interview for the Product Designer role at Linear.",
    });
    await this.add({
      sender: "jobs@example.invalid",
      subject: "UX Designer at Figma",
      body: "Thank you for applying for the UX Designer role at Figma. Your application is under review.",
    });
  }
}
