import { useState, type FormEvent } from "react";
import { buddyColorSchema, buddyShapeSchema, type Buddy as BuddyLook } from "@tetherbox/core/app";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { loginWithToken, queryKeys } from "../lib/api.ts";

function pick<T>(options: readonly T[], fallback: T): T {
  return options[Math.floor(Math.random() * options.length)] ?? fallback;
}

function randomLook(): Pick<BuddyLook, "shape" | "color"> {
  return {
    shape: pick(buddyShapeSchema.options, "circle"),
    color: pick(buddyColorSchema.options, "iris"),
  };
}

export function LoginScreen() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [token, setToken] = useState("");
  const [look] = useState(randomLook);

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
    <div className="grid min-h-svh bg-background lg:grid-cols-2">
      <div className="flex flex-col p-6 md:p-10">
        <span className="font-heading text-sm font-semibold tracking-tight">Tetherbox</span>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="flex w-full max-w-sm flex-col gap-6">
            <form onSubmit={handleSubmit}>
              <FieldGroup>
                <div className="flex flex-col items-center gap-2 text-center">
                  <h1 className="font-heading text-2xl font-semibold">Sign in to Tetherbox</h1>
                  <FieldDescription>Use the app token from your VM.</FieldDescription>
                </div>
                <Field data-invalid={mutation.error !== null}>
                  <FieldLabel htmlFor="app-token">App token</FieldLabel>
                  <Input
                    id="app-token"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Paste your app token"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    aria-invalid={mutation.error !== null}
                    autoFocus
                    required
                  />
                  <FieldError>{mutation.error?.message}</FieldError>
                </Field>
                <Field>
                  <Button
                    size="lg"
                    type="submit"
                    disabled={mutation.isPending || token.trim() === ""}
                  >
                    {mutation.isPending && <Spinner data-icon="inline-start" />}
                    Sign in
                  </Button>
                </Field>
              </FieldGroup>
            </form>
            {/* TODO: Remove this hint once the CLI setup command hands the user their app token. */}
            <FieldDescription className="px-6 text-center">
              Find your token by running{" "}
              <code className="font-mono text-xs">sudo cat /var/lib/tetherbox/app-token</code> on
              your VM.
            </FieldDescription>
          </div>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-secondary text-secondary-foreground lg:flex">
        <div className="absolute top-1/2 left-[60%] -translate-x-1/2 -translate-y-1/2">
          <Buddy {...look} gaze="left" size={440} className="opacity-60" />
        </div>
        <div className="relative flex max-w-lg flex-col justify-center gap-4 px-16">
          <h2 className="font-heading text-4xl font-semibold tracking-tight text-balance">
            Your assistant, on your own VM.
          </h2>
          <p className="text-base opacity-80">
            Tetherbox runs each turn on a Linux box you control. Your secrets stay with the daemon.
          </p>
        </div>
      </div>
    </div>
  );
}
