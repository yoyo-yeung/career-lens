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
    await this.add({
      sender: "applications@example.invalid",
      subject: "Application confirmation — Senior Product Designer at Stripe",
      body: "Thank you for applying. We received your application for Senior Product Designer at Stripe.",
    });
    await this.add({
      sender: "assessment@example.invalid",
      subject: "Assessment invitation — Design Engineer at Notion",
      body: "Please complete a technical test for the Design Engineer role at Notion.",
    });
    await this.add({
      sender: "careers@example.invalid",
      subject: "Application decision — UI Designer at Spotify",
      body: "We are proceeding with other candidates for the UI Designer role at Spotify.",
    });
    await this.add({
      sender: "recruitment@example.invalid",
      subject: "Interview invitation — two possible vacancies",
      body: "We invite you to an interview. Your applications include Product Designer at Linear and UX Designer at Figma. Please confirm which vacancy this invitation concerns.",
    });
  }
}
