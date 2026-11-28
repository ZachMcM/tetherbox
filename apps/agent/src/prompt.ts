import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  profileConfigSchema,
  profileLayout,
  type IntegrationConfig,
  type ProfileConfig,
  type SessionId,
  type TurnAttachment,
  type TurnTrigger,
} from "@tetherbox/core";

const MEMORY_PROMPT_BYTES = 8 * 1024;
const PROMPT_IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function isPromptImageMimeType(mimeType: string): boolean {
  return PROMPT_IMAGE_MIME_TYPES.has(mimeType);
}

function formatAttachmentSize(bytes: number): string {
  const kilobytes = bytes / 1024;

  return kilobytes >= 1024
    ? `${(kilobytes / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(kilobytes))} KB`;
}

function formatFileAttachments(attachments: readonly TurnAttachment[]): string {
  const lines = attachments.map(
    (attachment) =>
      `- ${attachment.name} (${attachment.mimeType}, ${formatAttachmentSize(attachment.size)}): ${attachment.path}`,
  );

  return `Attached files:\n${lines.join("\n")}`;
}

const RUNTIME_PROMPT = `You are Tetherbox, a personal assistant for an engineer, running inside one profile.
Your responses stream directly to the user in the active session. During background runs (cron, webhook, poll, or reminder), call the notify tool only when something needs the user's attention.
Your profile directory is your working directory.
${profileLayout.memory} is your memory index: a few always-relevant facts plus one line per file or
folder in ${profileLayout.memoryDir}/. Read those files when they are relevant, and follow the memory skill when you change them.
skills/ and modules/ hold what this profile can do.
Before writing a new skill, module, cron job, or webhook, call list_integrations. Enable a built-in that fits with enable_integration, copy one written in another profile with copy_integration, and otherwise follow the write-module, wrap-cli, or profile-jobs skill.
Never ask for API keys, tokens, or passwords in chat. When a secret, OAuth connection, or CLI login is missing, call request_auth so the user can set it up from a card in this chat.`;

async function readMemory(profileDir: string): Promise<string | undefined> {
  try {
    return await readFile(join(profileDir, profileLayout.memory), "utf8");
  } catch {
    return undefined;
  }
}

function capMemory(memory: string): string {
  const bytes = Buffer.from(memory, "utf8");

  if (bytes.length <= MEMORY_PROMPT_BYTES) {
    return memory;
  }

  const kept = bytes.subarray(0, MEMORY_PROMPT_BYTES).toString("utf8");

  return `${kept}\n\n[${profileLayout.memory} is ${bytes.length} bytes and was cut at ${MEMORY_PROMPT_BYTES}. Consolidate it: move details into ${profileLayout.memoryDir}/ and keep one index line per topic.]`;
}

export async function readProfileConfig(profileDir: string): Promise<ProfileConfig | undefined> {
  try {
    const raw = await readFile(join(profileDir, profileLayout.config), "utf8");

    return profileConfigSchema.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function formatIntegrationConfig(integrationConfig: IntegrationConfig): string | undefined {
  const entries = Object.entries(integrationConfig).filter(
    ([, fields]) => Object.keys(fields).length > 0,
  );

  if (entries.length === 0) {
    return undefined;
  }

  const lines = entries.flatMap(([integrationId, fields]) =>
    Object.entries(fields).map(([key, value]) => `- ${integrationId}.${key}: ${value}`),
  );

  return `# Integration config (${profileLayout.config})\n\n${lines.join("\n")}`;
}

export async function loadSystemPromptAppendix(
  profileDir: string,
  profileConfig: ProfileConfig | undefined,
  sessionId: SessionId,
): Promise<string[]> {
  const sections = [RUNTIME_PROMPT, `# Active session\n\n- sessionId: ${sessionId}`];
  const integrationConfigSection = formatIntegrationConfig(profileConfig?.integrationConfig ?? {});

  if (integrationConfigSection !== undefined) {
    sections.push(integrationConfigSection);
  }

  const memory = await readMemory(profileDir);

  if (memory !== undefined) {
    sections.push(`# Memory (${profileLayout.memory})\n\n${capMemory(memory)}`);
  }

  return sections;
}

export function formatTrigger(trigger: TurnTrigger): string {
  switch (trigger.kind) {
    case "user": {
      const fileAttachments = (trigger.attachments ?? []).filter(
        (attachment) => !isPromptImageMimeType(attachment.mimeType),
      );

      if (fileAttachments.length === 0) {
        return trigger.text;
      }

      const trimmedText = trigger.text.trim();
      const filesSection = formatFileAttachments(fileAttachments);

      return trimmedText === "" ? filesSection : `${trimmedText}\n\n${filesSection}`;
    }
    case "cron":
      return `Scheduled job "${trigger.job}" fired.\n\n${trigger.prompt}`;
    case "webhook":
      return `Webhook "${trigger.hook}" received a payload.\n\n${trigger.prompt}\n\n\`\`\`json\n${JSON.stringify(trigger.payload, null, 2)}\n\`\`\``;
    case "poll":
      return `Poll job "${trigger.job}" status: ${trigger.status}.\n\n${trigger.prompt}\n\n${trigger.output}`;
    case "reminder":
      return `Reminder "${trigger.name}" fired.\n\n${trigger.prompt}`;
    default: {
      const exhaustive: never = trigger;

      return exhaustive;
    }
  }
}
