import { useState, type ComponentProps, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@tetherbox/ui/components/input-group";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { loginWithToken, queryKeys } from "../lib/api.ts";

type BuddyProps = ComponentProps<typeof Buddy>;

export function LoginScreen() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [token, setToken] = useState("");
  const [tokenFocused, setTokenFocused] = useState(false);

  const mutation = useMutation({
    mutationFn: loginWithToken,
    onSuccess: async () => {
      setToken("");
      await queryClient.invalidateQueries({ queryKey: queryKeys.auth });
      await router.invalidate();
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const trimmed = token.trim();

    if (trimmed !== "") {
      mutation.mutate(trimmed);
    }
  };

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <BuddyCrew watching={tokenFocused} />
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-xl font-semibold tracking-tight">
              Welcome to Tetherbox
            </h1>
            <p className="text-sm text-muted-foreground">Sign in with your app token.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="w-full">
          <Field data-invalid={mutation.error !== null}>
            <FieldLabel htmlFor="app-token" className="sr-only">
              App token
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="app-token"
                type="password"
                autoComplete="current-password"
                placeholder="Paste your app token"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                onFocus={() => setTokenFocused(true)}
                onBlur={() => setTokenFocused(false)}
                aria-invalid={mutation.error !== null}
                autoFocus
                required
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="submit"
                  variant="default"
                  size="icon-xs"
                  aria-label="Sign in"
                  disabled={mutation.isPending || token.trim() === ""}
                >
                  {mutation.isPending ? <Spinner /> : <ArrowRightIcon />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {mutation.error !== null ? (
              <FieldError className="text-center">{mutation.error.message}</FieldError>
            ) : (
              // TODO: Remove this hint once the CLI setup command hands the user their app token.
              <FieldDescription className="text-center text-xs">
                Run <code className="font-mono">sudo cat /var/lib/tetherbox/app-token</code> on your
                VM.
              </FieldDescription>
            )}
          </Field>
        </form>
      </div>
    </div>
  );
}

function BuddyCrew({ watching }: { watching: boolean }) {
  const crew: BuddyProps[] = [
    { shape: "circle", color: "coral", gaze: watching ? "down" : "right", size: 32 },
    { shape: "squircle", color: "sky", gaze: watching ? "down" : "up", size: 40 },
    { shape: "triangle", color: "lime", gaze: watching ? "down" : "left", size: 32 },
  ];

  return (
    <div className="flex items-end gap-1">
      {crew.map((buddy) => (
        <Buddy key={buddy.color} {...buddy} />
      ))}
    </div>
  );
}
