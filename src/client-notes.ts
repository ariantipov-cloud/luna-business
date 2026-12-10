import { randomBytes } from "node:crypto";

const NOTE_ID_PATTERN = /^cn-[a-f0-9]{32}$/u;
const NOTE_BODY_PATTERN = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]{1,3000}$/u;
const NOTE_FIELDS = new Set(["body"]);

export interface ClientNoteInput {
  body: string;
}

export interface ClientNoteRecord extends ClientNoteInput {
  noteId: string;
  clientId: string;
  createdAt: string;
}

export interface ClientNoteListOptions {
  limit: number;
  offset: number;
}

export function newClientNoteId(): string {
  return `cn-${randomBytes(16).toString("hex")}`;
}

export function validClientNoteId(value: string): boolean {
  return NOTE_ID_PATTERN.test(value);
}

export function parseClientNoteInput(value: unknown): ClientNoteInput | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !NOTE_FIELDS.has(key)) || typeof record.body !== "string") return undefined;
  const body = record.body.trim();
  return NOTE_BODY_PATTERN.test(body) ? { body } : undefined;
}
