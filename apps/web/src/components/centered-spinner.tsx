import { Spinner } from "@tetherbox/ui/components/spinner";

export function CenteredSpinner() {
  return (
    <div className="flex justify-center py-6">
      <Spinner className="size-4 text-muted-foreground" />
    </div>
  );
}
