import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  defaultBuddy,
  mcpClientSecretKeys,
  mcpSecretKey,
  profileLayout,
  RpcError,
  type ProfileDetail,
  type ProfileHandlers,
  type ProfileId,
  type ProfileSummary,
} from "@tetherbox/core";
import type { BrowserSessions } from "../../../browser/sessions.ts";
import type { BrowserSignIns } from "../../../browser/sign-ins.ts";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import type { CliAuthFlows } from "../../../clis/auth-flows.ts";
import { deleteProfileHome } from "../../../clis/profile-homes.ts";
import type { DaemonConfig } from "../../../config.ts";
import { deleteProfileCredentials } from "../../../credentials/profile-credentials.ts";
import type { ProfileTable } from "../../../db/profiles.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { Poller } from "../../../jobs/poller.ts";
import { checkConnection } from "../../../profiles/connection-check.ts";
import {
  createProfileOnDisk,
  deleteProfileOnDisk,
  describeConfigErrors,
  findProfileIntegration,
  removeIntegrationOnDisk,
  profileSubdir,
  updateIntegrationConfigOnDisk,
  writeMcpServerFile,
} from "../../../profiles/files.ts";
import { toIntegrationSummary, type Starters } from "../../../profiles/starters.ts";
import { dropStaleMcpCredentials } from "../../../credentials/mcp-logins.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { ProfileSecretStores } from "../../../credentials/secret-store.ts";
import {
  loadProfile,
  type LoadedProfile,
  type ProfileRegistry,
} from "../../../profiles/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { requireProfile } from "./require-profile.ts";

export function createProfileHandlers({
  config,
  sessions,
  records,
  events,
  registry,
  scheduler,
  poller,
  reminders,
  turns,
  browserSessions,
  browserSignIns,
  starters,
  agentRunner,
  cliAuthFlows,
  oauth,
  profileSecrets,
}: {
  oauth: OAuthStore;
  profileSecrets: ProfileSecretStores;
  config: DaemonConfig;
  agentRunner: AgentProcessRunner;
  cliAuthFlows: CliAuthFlows;
  browserSessions: BrowserSessions;
  browserSignIns: BrowserSignIns;
  sessions: SessionTable;
  records: ProfileTable;
  events: DaemonEventBus;
  registry: ProfileRegistry;
  scheduler: Scheduler;
  poller: Poller;
  reminders: ReminderStore;
  turns: TurnRunner;
  starters: Starters;
}): ProfileHandlers {
  const toSummary = (profile: LoadedProfile): ProfileSummary => ({
    ...records.get(profile.id),
    id: profile.id,
    config: profile.config,
    integrationCount: profile.integrations.length + profile.mcpServers.size,
    cronCount: profile.cron.size,
    webhookCount: profile.webhooks.size,
    pollJobCount: poller.list(profile.id).length,
    reminderCount: reminders.list(profile.id).length,
  });

  const toDetail = async (profile: LoadedProfile): Promise<ProfileDetail> => {
    const load = await loadProfile(profile.id, profile.dir);

    return {
      ...records.get(profile.id),
      id: profile.id,
      config: profile.config,
      cron: [...profile.cron.entries()].map(([name, job]) => ({ name, job })),
      webhooks: [...profile.webhooks.entries()].map(([name, webhook]) => ({ name, webhook })),
      pollJobs: poller.list(profile.id),
      reminders: reminders.list(profile.id),
      issues: load.issues,
      integrations: profile.integrations.map(toIntegrationSummary),
      mcpServers: [...profile.mcpServers.entries()].map(([name, server]) => ({ name, server })),
    };
  };

  const reloadOrThrow = async (id: ProfileId): Promise<LoadedProfile> => {
    const load = await registry.reload(id);

    if (load.kind === "invalid") {
      throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
    }

    scheduler.sync(load.profile);

    return load.profile;
  };

  return {
    list() {
      return registry.all().map(toSummary);
    },
    async get(id) {
      return toDetail(requireProfile(registry, id));
    },
    async create(input) {
      await createProfileOnDisk({ profilesDir: config.profilesDir, starters, input });
      records.upsert(input.id, {
        name: input.name,
        model: input.model ?? null,
        buddy: input.buddy ?? defaultBuddy(input.id),
      });

      return toDetail(await reloadOrThrow(input.id));
    },
    async update(id, { name, model, buddy, integrationConfig }) {
      const profile = requireProfile(registry, id);
      const fileChanged = integrationConfig !== undefined;

      if (fileChanged) {
        await updateIntegrationConfigOnDisk(profile.dir, integrationConfig);
      }

      if (name !== undefined || model !== undefined || buddy !== undefined) {
        records.upsert(id, {
          ...(name !== undefined && { name }),
          ...(model !== undefined && { model }),
          ...(buddy !== undefined && { buddy }),
        });
      }

      return toDetail(fileChanged ? await reloadOrThrow(id) : profile);
    },
    async delete(id) {
      requireProfile(registry, id);
      scheduler.remove(id);

      const existingIds = sessions.list(id).map((session) => session.id);

      try {
        await turns.cancelProfile(id, existingIds);
        poller.cancelByProfile(id);
        reminders.cancelByProfile(id);
        cliAuthFlows.cancelProfile(id);

        const deletedIds = sessions.deleteByProfile(id);

        await rm(join(config.sessionsDir, id), { recursive: true, force: true });
        await deleteProfileCredentials(config.dataDir, id);
        await deleteProfileHome(agentRunner, id);
        await deleteProfileOnDisk(config.profilesDir, id);
        await registry.remove(id);
        records.delete(id);
        await browserSignIns.endForProfile(id);
        await browserSessions.deleteProfileData(id);

        for (const sessionId of deletedIds) {
          events.emit({ kind: "session_deleted", profileId: id, sessionId });
        }
      } finally {
        turns.finishProfileDeletion(id);
      }
    },
    async addStarter(id, starterId, { config: starterConfig }) {
      const outcome = await starters.add({
        profileDir: requireProfile(registry, id).dir,
        starterId,
        config: starterConfig,
      });

      if (!outcome.ok) {
        throw new RpcError(400, describeConfigErrors(starterId, outcome.errors));
      }

      return toDetail(await reloadOrThrow(id));
    },
    async removeIntegration(id, ref) {
      const profile = requireProfile(registry, id);

      await removeIntegrationOnDisk(profile, findProfileIntegration(profile, ref));

      return toDetail(await reloadOrThrow(id));
    },
    checkIntegrationConnection(id, ref, input) {
      const profile = requireProfile(registry, id);

      return checkConnection({
        integration: findProfileIntegration(profile, ref),
        input,
        runner: agentRunner,
        profileId: id,
      });
    },
    async saveMcpServer(id, name, server) {
      await writeMcpServerFile(requireProfile(registry, id).dir, name, server);

      const reloaded = await reloadOrThrow(id);

      await dropStaleMcpCredentials({ oauth, secrets: profileSecrets(id), profile: reloaded });

      return toDetail(reloaded);
    },
    async removeMcpServer(id, name) {
      const profile = requireProfile(registry, id);

      if (!profile.mcpServers.has(name)) {
        throw new RpcError(404, `profile "${id}" has no MCP server "${name}"`);
      }

      await rm(join(await profileSubdir(profile.dir, profileLayout.mcpDir), `${name}.json`), {
        force: true,
      });
      const secrets = profileSecrets(id);
      const { clientId, clientSecret } = mcpClientSecretKeys(name);

      await oauth.logout(id, mcpSecretKey(name));
      await secrets.delete(mcpSecretKey(name));

      for (const key of [clientId, clientSecret]) {
        if ((await secrets.get(key))?.binding.kind === "mcp-client") {
          await secrets.delete(key);
        }
      }

      return toDetail(await reloadOrThrow(id));
    },
    cancelPollJob(id, name) {
      requireProfile(registry, id);

      return { cancelled: poller.cancel(id, name) };
    },
    cancelReminder(id, name) {
      requireProfile(registry, id);

      return { cancelled: reminders.cancel(id, name) };
    },
  };
}
