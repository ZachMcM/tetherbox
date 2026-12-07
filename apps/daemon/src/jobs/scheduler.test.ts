import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { botIdSchema, entryNameSchema, type CronJob } from "@tetherbox/core";
import type { LoadedBot } from "../bots/registry.ts";
import { Scheduler } from "./scheduler.ts";

function makeBot(id: string, jobs: Record<string, CronJob>): LoadedBot {
  const cron = new Map(
    Object.entries(jobs).map(([name, job]) => [entryNameSchema.parse(name), job]),
  );

  return {
    id: botIdSchema.parse(id),
    dir: `/tmp/${id}`,
    cron,
    webhooks: new Map(),
  };
}

describe("Scheduler cron overlap protection", () => {
  it("skips ticks while the previous run is still pending and resumes after it settles", async () => {
    let fireCount = 0;
    let resolveFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      resolveFirstStarted = resolve;
    });
    let releaseFirst!: () => void;

    const scheduler = new Scheduler(
      () => {
        fireCount += 1;

        if (fireCount === 1) {
          resolveFirstStarted();

          return new Promise<void>((done) => {
            releaseFirst = done;
          });
        }

        return Promise.resolve();
      },
      () => "UTC",
    );

    const bot = makeBot("work", {
      heartbeat: {
        schedule: "* * * * * *",
        prompt: "ping",
      },
    });

    try {
      const issues = scheduler.sync(bot);

      assert.deepEqual(issues, []);
      await firstStarted;

      // Reloading the bot while a run is in flight must not lose overlap protection.
      scheduler.sync(bot);
      await new Promise<void>((done) => setTimeout(done, 1300));
      assert.equal(fireCount, 1);

      releaseFirst();
      await new Promise<void>((done) => setTimeout(done, 1300));
      assert.ok(fireCount >= 2, `expected fireCount >= 2 after release, got ${fireCount}`);
    } finally {
      scheduler.stopAll();
    }
  });
});
