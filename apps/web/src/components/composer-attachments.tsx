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

interface ComposerAttachment {
  id: string;
  file: File;
  previewUrl: string | null;
}

function releasePreviews(attachments: readonly ComposerAttachment[]) {
  for (const attachment of attachments) {
    if (attachment.previewUrl !== null) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
  }
}

export function useComposerAttachments() {
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(attachments);

  useEffect(() => {
    latest.current = attachments;
  }, [attachments]);

  useEffect(() => () => releasePreviews(latest.current), []);

  const add = (files: FileList | readonly File[]) => {
    const incoming = Array.from(files);

    if (incoming.length === 0) {
      return;
    }

    const maxMb = Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024));
    const oversized = incoming.find((file) => file.size > MAX_ATTACHMENT_BYTES);
    const validFiles = incoming.filter((file) => file.size <= MAX_ATTACHMENT_BYTES);
    const remainingSlots = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - latest.current.length);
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

    const added = accepted.map((file) => ({
      id: crypto.randomUUID(),
      file,
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    }));

    setAttachments((current) => [...current, ...added]);
  };

  const remove = (...ids: string[]) => {
    setError(null);
    setAttachments((current) => {
      releasePreviews(current.filter((attachment) => ids.includes(attachment.id)));

      return current.filter((attachment) => !ids.includes(attachment.id));
    });
  };

  const dropTarget = {
    onDragOver: (event: DragEvent<HTMLFormElement>) => {
      if (event.dataTransfer.types.includes("Files")) {
        event.preventDefault();
      }
    },
    onDrop: (event: DragEvent<HTMLFormElement>) => {
      if (event.dataTransfer.files.length > 0) {
        event.preventDefault();
        add(event.dataTransfer.files);
      }
    },
  };

  return { attachments, error, add, remove, dropTarget };
}

export function AttachmentButton({ onFiles }: { onFiles: (files: FileList) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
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
}: {
  attachments: readonly ComposerAttachment[];
  onRemove: (id: string) => void;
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
