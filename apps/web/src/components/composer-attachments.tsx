import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  formatAttachmentSize,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from "@tetherbox/core/app";
import { FileTextIcon, PlusIcon, XIcon } from "lucide-react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@tetherbox/ui/components/attachment";
import { InputGroupAddon, InputGroupButton } from "@tetherbox/ui/components/input-group";
import { releaseAttachmentPreviews, type DraftAttachment } from "../lib/drafts.ts";

export type ComposerAttachmentsSource =
  | { kind: "local"; scope?: string }
  | {
      kind: "external";
      attachments: readonly DraftAttachment[];
      onAdd: (added: readonly DraftAttachment[]) => void;
      onRemove: (ids: readonly string[]) => void;
    };

export function useComposerAttachments(
  source: ComposerAttachmentsSource = { kind: "local" },
  disabled = false,
) {
  const [localAttachments, setLocalAttachments] = useState<DraftAttachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const attachments = source.kind === "external" ? source.attachments : localAttachments;
  const latestLocal = useRef(localAttachments);
  const scopeKey = source.kind === "external" ? "external" : `local:${source.scope ?? ""}`;
  const prevScopeKey = useRef(scopeKey);

  useEffect(() => {
    latestLocal.current = localAttachments;
  }, [localAttachments]);

  useEffect(() => {
    if (prevScopeKey.current !== scopeKey) {
      prevScopeKey.current = scopeKey;
      setError(null);

      if (latestLocal.current.length > 0) {
        releaseAttachmentPreviews(latestLocal.current);
        setLocalAttachments([]);
      }
    }
  }, [scopeKey]);

  useEffect(() => () => releaseAttachmentPreviews(latestLocal.current), []);

  const add = (files: FileList | readonly File[]) => {
    if (disabled) {
      return;
    }

    const incoming = Array.from(files);

    if (incoming.length === 0) {
      return;
    }

    const maxMb = Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024));
    const oversized = incoming.find((file) => file.size > MAX_ATTACHMENT_BYTES);
    const validFiles = incoming.filter((file) => file.size <= MAX_ATTACHMENT_BYTES);
    const remainingSlots = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - attachments.length);
    const accepted = validFiles.slice(0, remainingSlots);

    if (oversized !== undefined) {
      setError(`"${oversized.name}" exceeds the ${maxMb} MB file size limit.`);
    } else if (validFiles.length > remainingSlots) {
      setError(`Up to ${MAX_ATTACHMENTS_PER_MESSAGE} files can be attached per message.`);
    } else {
      setError(null);
    }

    if (accepted.length === 0) {
      return;
    }

    const added: DraftAttachment[] = accepted.map((file) => ({
      id: crypto.randomUUID(),
      file,
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    }));

    if (source.kind === "external") {
      source.onAdd(added);
    } else {
      setLocalAttachments((current) => [...current, ...added]);
    }
  };

  const remove = (...ids: string[]) => {
    if (disabled) {
      return;
    }

    setError(null);

    if (source.kind === "external") {
      source.onRemove(ids);

      return;
    }

    setLocalAttachments((current) => {
      releaseAttachmentPreviews(current.filter((attachment) => ids.includes(attachment.id)));

      return current.filter((attachment) => !ids.includes(attachment.id));
    });
  };

  const dropTarget = {
    onDragOver: (event: DragEvent<HTMLFormElement>) => {
      if (!disabled && event.dataTransfer.types.includes("Files")) {
        event.preventDefault();
      }
    },
    onDrop: (event: DragEvent<HTMLFormElement>) => {
      if (!disabled && event.dataTransfer.files.length > 0) {
        event.preventDefault();
        add(event.dataTransfer.files);
      }
    },
  };

  return { attachments, error, add, remove, dropTarget };
}

export function AttachmentButton({
  onFiles,
  disabled = false,
}: {
  onFiles: (files: FileList) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        disabled={disabled}
        onChange={(event) => {
          if (event.target.files !== null) {
            onFiles(event.target.files);
          }

          event.target.value = "";
        }}
      />
      <InputGroupButton
        variant="ghost"
        size="icon-sm"
        aria-label="Attach files"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <PlusIcon />
      </InputGroupButton>
    </>
  );
}

export function AttachmentList({
  attachments,
  onRemove,
  disabled = false,
}: {
  attachments: readonly DraftAttachment[];
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  if (attachments.length === 0) {
    return null;
  }

  return (
    <InputGroupAddon align="block-start" className="px-3 pt-3">
      <AttachmentGroup className="w-full">
        {attachments.map((attachment) => (
          <Attachment key={attachment.id} size="sm">
            <AttachmentMedia variant={attachment.previewUrl === null ? "icon" : "image"}>
              {attachment.previewUrl === null ? (
                <FileTextIcon />
              ) : (
                <img src={attachment.previewUrl} alt="" />
              )}
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle className="text-foreground">{attachment.file.name}</AttachmentTitle>
              <AttachmentDescription>
                {formatAttachmentSize(attachment.file.size)}
              </AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction
                aria-label={`Remove ${attachment.file.name}`}
                disabled={disabled}
                onClick={() => onRemove(attachment.id)}
              >
                <XIcon />
              </AttachmentAction>
            </AttachmentActions>
          </Attachment>
        ))}
      </AttachmentGroup>
    </InputGroupAddon>
  );
}
