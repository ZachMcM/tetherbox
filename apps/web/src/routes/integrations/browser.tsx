import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { browserLoginUrlSchema } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { BrowserSignInPanel } from "../../components/browser-sign-in/browser-sign-in-panel.tsx";
import { SectionHeader } from "../../components/settings/shared.tsx";

function BrowserPage() {
  const { url } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [draft, setDraft] = useState(url ?? "");
  const [active, setActive] = useState(url);
  const [error, setError] = useState<string | null>(null);

  const clearSearch = () => {
    if (url !== undefined) {
      void navigate({ search: {}, replace: true });
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = browserLoginUrlSchema.safeParse(draft.trim());

    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Enter a valid sign-in URL.");

      return;
    }

    setError(null);
    setDraft(result.data);
    setActive(result.data);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Browser sign-ins"
        description="Sign in to websites in the browser your agents use. Logins stay signed in for every profile on this VM."
      />
      <form className="space-y-2" onSubmit={submit}>
        <div className="flex items-center gap-2">
          <Input
            className="min-w-0"
            aria-label="Sign-in URL"
            placeholder="https://example.com/login"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            required
          />
          <Button type="submit" disabled={active !== undefined}>
            Sign in
          </Button>
        </div>
        {error !== null && <FieldError>{error}</FieldError>}
      </form>
      {active !== undefined && (
        <BrowserSignInPanel
          key={active}
          url={active}
          onStarted={clearSearch}
          onClose={() => {
            setActive(undefined);
            clearSearch();
          }}
        />
      )}
    </div>
  );
}

export const Route = createFileRoute("/integrations/browser")({
  validateSearch: (search: Record<string, unknown>): { url?: string } => {
    const result = browserLoginUrlSchema.safeParse(search.url);

    return result.success ? { url: result.data } : {};
  },
  component: BrowserPage,
});
