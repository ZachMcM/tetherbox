import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowRightIcon, KeyRoundIcon } from "lucide-react";
import { FieldError } from "@tetherbox/ui/components/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@tetherbox/ui/components/input-group";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { loginWithToken, queryKeys } from "../lib/api.ts";

export function LoginScreen() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [token, setToken] = useState("");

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
      <form onSubmit={handleSubmit} className="flex w-full max-w-xs flex-col items-center gap-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Tetherbox</h1>
        <InputGroup className="h-10">
          <InputGroupAddon>
            <KeyRoundIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="password"
            autoComplete="current-password"
            aria-label="App token"
            placeholder="App token"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            aria-invalid={mutation.error !== null}
            autoFocus
            required
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-sm"
              aria-label="Sign in"
              disabled={mutation.isPending || token.trim() === ""}
            >
              {mutation.isPending ? <Spinner /> : <ArrowRightIcon />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {mutation.error !== null && (
          <FieldError className="-mt-3 text-center">{mutation.error.message}</FieldError>
        )}
      </form>
    </div>
  );
}
