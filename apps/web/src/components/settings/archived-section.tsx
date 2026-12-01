import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArchiveIcon, ArchiveRestoreIcon, SearchIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@tetherbox/ui/components/input-group";
import { profilesQueryOptions, sessionsQueryOptions } from "../../lib/queries.ts";
import { useSetSessionArchived } from "../../lib/session-archive.ts";
import { SectionHeader } from "./shared.tsx";

const archivedDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function ArchivedSection() {
  const [search, setSearch] = useState("");
  const sessionsQuery = useQuery(sessionsQueryOptions);
  const profilesQuery = useQuery(profilesQueryOptions);
  const setArchived = useSetSessionArchived();

  const profileById = new Map(
    (profilesQuery.data?.profiles ?? []).map((profile) => [profile.id, profile]),
  );
  const archived = (sessionsQuery.data?.sessions ?? [])
    .flatMap((session) =>
      session.archivedAt === null ? [] : [{ session, archivedAt: session.archivedAt }],
    )
    .toSorted((a, b) => b.archivedAt.localeCompare(a.archivedAt));
  const query = search.trim().toLowerCase();
  const matches = archived.filter(
    ({ session }) =>
      query === "" ||
      session.title.toLowerCase().includes(query) ||
      (profileById.get(session.profileId)?.name.toLowerCase().includes(query) ?? false),
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Archived chats"
        description="Archived conversations are hidden from the sidebar. Unarchive one to bring it back."
      />

      {archived.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ArchiveIcon />
            </EmptyMedia>
            <EmptyTitle>No archived chats</EmptyTitle>
            <EmptyDescription>
              Archive a conversation from the sidebar to hide it. It shows up here so you can bring
              it back.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search archived chats"
              aria-label="Search archived chats"
            />
          </InputGroup>

          {matches.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchIcon />
                </EmptyMedia>
                <EmptyTitle>No matches</EmptyTitle>
                <EmptyDescription>No archived chats match this search.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {matches.map(({ session, archivedAt }) => {
                const profile = profileById.get(session.profileId);

                return (
                  <div key={session.id} className="flex items-center gap-3 px-4 py-3">
                    {profile !== undefined && <Buddy {...profile.buddy} size={28} />}
                    <Link
                      to="/sessions/$sessionId"
                      params={{ sessionId: session.id }}
                      className="min-w-0 flex-1 hover:underline"
                    >
                      <div className="truncate text-sm font-medium">{session.title}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {profile?.name ?? session.profileId} · Archived{" "}
                        {archivedDateFormat.format(new Date(archivedAt))}
                      </div>
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={setArchived.isPending}
                      onClick={() => setArchived.mutate({ sessionId: session.id, archived: false })}
                    >
                      <ArchiveRestoreIcon data-icon="inline-start" />
                      <span>Unarchive</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
