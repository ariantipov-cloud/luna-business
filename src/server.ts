import { createAppServer } from "./app.ts";
import { createPostgresTenantRepository, createSqlPool, databaseUrlFromEnvironment } from "./database.ts";
import { createMarketingCampaignGeneratorFromEnvironment } from "./marketing.ts";

const port = Number(process.env.PORT ?? "3000");
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const botToken = process.env.TELEGRAM_BOT_TOKEN;
const databaseUrl = databaseUrlFromEnvironment();
const pool = databaseUrl === undefined ? undefined : createSqlPool(databaseUrl);
const repository = pool === undefined ? undefined : createPostgresTenantRepository(pool);
const cleanupFollowUpContacts = async () => {
  if (repository === undefined) return;
  try {
    await repository.expireFollowUpContactData(Math.floor(Date.now() / 1_000));
  } catch {
    process.stderr.write("LUNA follow-up privacy cleanup failed\n");
  }
};
let followUpCleanupTimer: ReturnType<typeof setInterval> | undefined;
if (repository !== undefined) {
  void cleanupFollowUpContacts();
  followUpCleanupTimer = setInterval(() => { void cleanupFollowUpContacts(); }, 60 * 60 * 1_000);
  followUpCleanupTimer.unref();
}
const server = createAppServer({
  webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? "",
  botUsername: process.env.TELEGRAM_BOT_USERNAME ?? "example_business_bot",
  marketingGenerator: createMarketingCampaignGeneratorFromEnvironment(),
  ...(repository === undefined ? {} : { repository }),
  ...(botToken === undefined ? {} : { botToken }),
  sessionPersistenceAvailable: pool !== undefined
});

if (pool !== undefined) {
  server.on("close", () => {
    if (followUpCleanupTimer !== undefined) clearInterval(followUpCleanupTimer);
    void pool.end();
  });
}

server.listen(port, host);
