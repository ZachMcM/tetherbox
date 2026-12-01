import {
  entryNameSchema,
  integrationIdSchema,
  integrationKindSchema,
  profileIdSchema,
  secretKeySchema,
  type EntryName,
  type IntegrationKind,
  type ProfileId,
  type SecretKey,
} from "@tetherbox/core/app";

export type IntegrationFocus = "settings" | "sign-in";

const INTEGRATION_FOCUSES: readonly IntegrationFocus[] = ["settings", "sign-in"];

function parseIntegrationFocus(raw: string | undefined): IntegrationFocus | undefined {
  return INTEGRATION_FOCUSES.find((focus) => focus === raw);
}

export type ManagerView =
  | { kind: "home" }
  | { kind: "add" }
  | { kind: "integration"; integrationKind: IntegrationKind; id: string; focus?: IntegrationFocus }
  | { kind: "mcp"; name: EntryName }
  | { kind: "custom-mcp" }
  | { kind: "new-secret" }
  | { kind: "edit-secret"; key: SecretKey }
  | { kind: "custom-oauth" };

export interface ManageTarget {
  profileId: ProfileId;
  view: ManagerView;
}

export interface ProfileSearch {
  manage?: string;
  newProfile?: true;
}

export const HOME_VIEW: ManagerView = { kind: "home" };

function viewSegments(view: ManagerView): string[] {
  switch (view.kind) {
    case "home":
      return [];
    case "add":
    case "custom-mcp":
    case "new-secret":
    case "custom-oauth":
      return [view.kind];
    case "integration":
      return view.focus === undefined
        ? [view.kind, view.integrationKind, view.id]
        : [view.kind, view.integrationKind, view.id, view.focus];
    case "mcp":
      return [view.kind, view.name];
    case "edit-secret":
      return [view.kind, view.key];
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

function parseView(segments: readonly string[]): ManagerView | undefined {
  const [kind, first, second, third] = segments;

  switch (kind) {
    case undefined:
      return HOME_VIEW;
    case "add":
    case "custom-mcp":
    case "new-secret":
    case "custom-oauth":
      return segments.length === 1 ? { kind } : undefined;
    case "integration": {
      const integrationKind = integrationKindSchema.safeParse(first);
      const id = integrationIdSchema.safeParse(second);
      const focus = parseIntegrationFocus(third);

      if (!integrationKind.success || !id.success) {
        return undefined;
      }

      if (segments.length === 3) {
        return { kind, integrationKind: integrationKind.data, id: id.data };
      }

      return segments.length === 4 && focus !== undefined
        ? { kind, integrationKind: integrationKind.data, id: id.data, focus }
        : undefined;
    }
    case "mcp": {
      const name = entryNameSchema.safeParse(first);

      return name.success && segments.length === 2 ? { kind, name: name.data } : undefined;
    }
    case "edit-secret": {
      const key = secretKeySchema.safeParse(first);

      return key.success && segments.length === 2 ? { kind, key: key.data } : undefined;
    }
    default:
      return undefined;
  }
}

export function parseManageTarget(search: ProfileSearch): ManageTarget | undefined {
  if (search.manage === undefined) {
    return undefined;
  }

  const [rawProfileId, ...segments] = search.manage.split("/");
  const profileId = profileIdSchema.safeParse(rawProfileId);
  const view = parseView(segments);

  return profileId.success && view !== undefined ? { profileId: profileId.data, view } : undefined;
}

export function validateProfileSearch(search: Record<string, unknown>): ProfileSearch {
  if (search.newProfile === true) {
    return { newProfile: true };
  }

  const candidate: ProfileSearch =
    typeof search.manage === "string" ? { manage: search.manage } : {};

  return parseManageTarget(candidate) !== undefined ? candidate : {};
}

export function withoutProfileSearch<T extends ProfileSearch>(
  search: T,
): Omit<T, keyof ProfileSearch> {
  const { manage: _manage, newProfile: _newProfile, ...rest } = search;

  return rest;
}

export function manageSearch({ profileId, view }: ManageTarget): ProfileSearch {
  return { manage: [profileId, ...viewSegments(view)].join("/") };
}
