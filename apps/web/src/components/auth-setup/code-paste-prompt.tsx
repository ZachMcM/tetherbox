import type { FormEvent } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { Button, buttonVariants } from "@tetherbox/ui/components/button";
import { Input } from "@tetherbox/ui/components/input";

export function CodePastePrompt({
  inputId,
  title,
  description,
  placeholder,
  value,
  pending,
  authUrl,
  requireValue = true,
  onChange,
  onSubmit,
}: {
  inputId: string;
  title: string;
  description?: string | undefined;
  placeholder?: string | undefined;
  value: string;
  pending: boolean;
  authUrl?: string | undefined;
  requireValue?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (!requireValue || value.trim() !== "") {
      onSubmit();
    }
  };

  const form = (
    <form onSubmit={handleSubmit} className="flex w-full items-center gap-2">
      <Input
        id={inputId}
        value={value}
        placeholder={placeholder ?? "Paste code here"}
        onChange={(event) => onChange(event.target.value)}
        className="font-mono text-xs"
        autoComplete="off"
        autoFocus
        required={requireValue}
      />
      <Button type="submit" size="sm" disabled={pending || (requireValue && value.trim() === "")}>
        {pending ? "Submitting…" : "Continue"}
      </Button>
    </form>
  );

  return (
    <div className="space-y-2.5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground">{title}</div>
          {description !== undefined && (
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {authUrl !== undefined && (
          <a
            href={authUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline", size: "xs" })}
          >
            <span>Open sign-in page</span>
            <ExternalLinkIcon className="size-3" />
          </a>
        )}
      </div>
      {form}
    </div>
  );
}
