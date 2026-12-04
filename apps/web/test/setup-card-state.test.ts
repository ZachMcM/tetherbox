import assert from "node:assert/strict";
import { test } from "node:test";
import type { IntegrationsResponse, StarterSummary } from "@tetherbox/core/app";
import { resolveSetupCardState } from "../src/lib/setup-card-state.ts";

const emptyIntegrations: IntegrationsResponse = {
  integrations: [],
  config: {},
  issues: [],
};

const jevIntegrations: IntegrationsResponse = {
  integrations: [
    {
      kind: "module",
      enabledProfileIds: ["work"],
      integration: {
        id: "jev",
        kind: "module",
        name: "Jev",
        secrets: [
          {
            kind: "fixed",
            key: "TYPESAFE_API_KEY",
            binding: {
              kind: "proxy",
              domains: ["api.typesafe.example"],
              inject: { kind: "bearer" },
            },
          },
        ],
        configFields: [],
        hasConnectionCheck: false,
      },
    },
  ],
  config: {},
  issues: [],
};

const ghStarter: StarterSummary = {
  id: "gh",
  kind: "skill",
  name: "GitHub",
  secrets: [],
  configFields: [],
  hasConnectionCheck: false,
};

test("shows loading instead of missing while the turn or tool is still running", () => {
  const runningTurn = resolveSetupCardState({
    ref: { kind: "module", id: "jev" },
    integrationsData: emptyIntegrations,
    integrationsPending: false,
    integrationsFetching: false,
    integrationsError: null,
    starters: [],
    startersPending: false,
    toolStatus: "done",
    turnRunning: true,
  });

  assert.deepEqual(runningTurn, { kind: "loading", name: "jev" });

  const refetching = resolveSetupCardState({
    ref: { kind: "module", id: "jev" },
    integrationsData: emptyIntegrations,
    integrationsPending: false,
    integrationsFetching: true,
    integrationsError: null,
    starters: [],
    startersPending: false,
    toolStatus: "done",
    turnRunning: false,
  });

  assert.deepEqual(refetching, { kind: "loading", name: "jev" });
});

test("resolves installed module with its manifest name and secrets", () => {
  const state = resolveSetupCardState({
    ref: { kind: "module", id: "jev" },
    integrationsData: jevIntegrations,
    integrationsPending: false,
    integrationsFetching: false,
    integrationsError: null,
    starters: [],
    startersPending: false,
    toolStatus: "done",
    turnRunning: false,
  });

  assert.equal(state.kind, "installed");
  assert.equal(state.name, "Jev");
  assert.equal(state.entry.kind, "module");
  assert.equal(state.entry.integration.secrets[0]?.key, "TYPESAFE_API_KEY");
});

test("offers starter installation when an uninstalled ref matches a starter", () => {
  const state = resolveSetupCardState({
    ref: { kind: "skill", id: "gh" },
    integrationsData: emptyIntegrations,
    integrationsPending: false,
    integrationsFetching: false,
    integrationsError: null,
    starters: [ghStarter],
    startersPending: false,
    toolStatus: "done",
    turnRunning: false,
  });

  assert.deepEqual(state, { kind: "install-starter", name: "GitHub", starter: ghStarter });
});

test("surfaces manifest validation issues for the matching integration only", () => {
  const withIssue = resolveSetupCardState({
    ref: { kind: "module", id: "jev" },
    integrationsData: {
      integrations: [],
      config: {},
      issues: [
        {
          file: "/srv/tetherbox/integrations/modules/jev-other/integration.json",
          message: "unrelated issue",
        },
        {
          file: "/srv/tetherbox/integrations/modules/jev/integration.json",
          message: "missing name",
        },
      ],
    },
    integrationsPending: false,
    integrationsFetching: false,
    integrationsError: null,
    starters: [],
    startersPending: false,
    toolStatus: "done",
    turnRunning: false,
  });

  assert.deepEqual(withIssue, {
    kind: "manifest-issue",
    name: "jev",
    message: "missing name",
  });
});

test("falls back to missing only when settled with no entry, starter, or manifest issue", () => {
  const state = resolveSetupCardState({
    ref: { kind: "module", id: "jev" },
    integrationsData: emptyIntegrations,
    integrationsPending: false,
    integrationsFetching: false,
    integrationsError: null,
    starters: [],
    startersPending: false,
    toolStatus: "done",
    turnRunning: false,
  });

  assert.deepEqual(state, { kind: "missing", name: "jev" });
});
