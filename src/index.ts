import { app } from "./app";
import { runScheduledCapture } from "./capture";
import type { Env } from "./config";
import { log } from "./logger";

export default {
  fetch: app.fetch,
  async scheduled(
    controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    try {
      await runScheduledCapture(env, {
        now: new Date(controller.scheduledTime),
      });
    } catch (error) {
      // Defesa em profundidade: o cron nunca deve derrubar o Worker.
      log("error", "scheduled_unhandled_error", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
};
