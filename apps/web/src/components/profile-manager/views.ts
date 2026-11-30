import {
  entryNameSchema,
  integrationIdSchema,
  integrationKindSchema,
  oauthPresetSchema,
  profileIdSchema,
  secretKeySchema,
  type EntryName,
  type IntegrationKind,
  type OAuthPresetId,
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
  | { kind: "custom-oauth" }
  | { kind: "connect-preset"; preset: OAuthPresetId };

export type ProfileDialogTarget =
  | { kind: "create" }
  | { kind: "manage"; profileId: ProfileId; view: ManagerView };

export interface ProfileDialogSearch {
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
    case "connect-preset":
      return [view.kind, view.preset];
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
    case "connect-preset": {
      const preset = oauthPresetSchema.safeParse(first);

      return preset.success && segments.length === 2 ? { kind, preset: preset.data } : undefined;
    }
    default:
      return undefined;
  }
}

export function parseProfileDialog(search: ProfileDialogSearch): ProfileDialogTarget | undefined {
  if (search.newProfile === true) {
    return { kind: "create" };
  }

  if (search.manage === undefined) {
    return undefined;
  }

  const [rawProfileId, ...segments] = search.manage.split("/");
  const profileId = profileIdSchema.safeParse(rawProfileId);
  const view = parseView(segments);

  return profileId.success && view !== undefined
    ? { kind: "manage", profileId: profileId.data, view }
    : undefined;
}

export function validateProfileDialogSearch(search: Record<string, unknown>): ProfileDialogSearch {
  const candidate: ProfileDialogSearch = {
    ...(typeof search.manage === "string" && { manage: search.manage }),
    ...(search.newProfile === true && { newProfile: true }),
  };

  return parseProfileDialog(candidate) !== undefined ? candidate : {};
}

export function withoutProfileDialog<T extends ProfileDialogSearch>(
  search: T,
): Omit<T, keyof ProfileDialogSearch> {
  const { manage: _manage, newProfile: _newProfile, ...rest } = search;

  return rest;
}

export function profileDialogSearch(target: ProfileDialogTarget | null): ProfileDialogSearch {
  if (target === null) {
    return {};
  }

  if (target.kind === "create") {
    return { newProfile: true };
  }

  return { manage: [target.profileId, ...viewSegments(target.view)].join("/") };
}
