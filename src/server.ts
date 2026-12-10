import { createAppServer } from "./app.ts";
import { createPostgresTenantRepository, createSqlPool, databaseUrlFromEnvironment } from "./database.ts";
import { createMarketingCampaignGeneratorFromEnvironment } from "./marketing.ts";
import { startWorkspaceEventWorker } from "./workspace-event-worker.ts";

const port = Number(process.env.PORT ?? "3000");
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const botToken = process.env.TELEGRAM_BOT_TOKEN;
const railwayPublicDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
const publicBaseUrl = process.env.PUBLIC_BASE_URL ??
  (railwayPublicDomain !== undefined && /^[A-Za-z0-9.-]+$/u.test(railwayPublicDomain)
    ? `https://${railwayPublicDomain}` : undefined);
const databaseUrl = databaseUrlFromEnvironment();
const pool = databaseUrl === undefined ? undefined : createSqlPool(databaseUrl);
const repository = pool === undefined ? undefined : createPostgresTenantRepository(pool);
const stopWorkspaceEventWorker = repository === undefined ? undefined : startWorkspaceEventWorker(repository);
const cleanupPrivacyData = async () => {
  if (repository === undefined) return;
  try {
    await repository.expireFollowUpContactData(Math.floor(Date.now() / 1_000));
    await repository.expireBusinessChatAiData(Math.floor(Date.now() / 1_000));
  } catch {
    process.stderr.write("LUNA privacy cleanup failed\n");
  }
};
let privacyCleanupTimer: ReturnType<typeof setInterval> | undefined;
if (repository !== undefined) {
  void cleanupPrivacyData();
  privacyCleanupTimer = setInterval(() => { void cleanupPrivacyData(); }, 60 * 60 * 1_000);
  privacyCleanupTimer.unref();
}
const server = createAppServer({
  webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? "",
  botUsername: process.env.TELEGRAM_BOT_USERNAME ?? "example_business_bot",
  ...(publicBaseUrl === undefined ? {} : { publicBaseUrl }),
  marketingGenerator: createMarketingCampaignGeneratorFromEnvironment(process.env, undefined, repository),
  onTelegramBusinessConnectionDiagnostic: ({ result }) => {
    process.stdout.write(`${JSON.stringify({ event: "telegram_business_connection", result })}\n`);
  },
  onTelegramBusinessMessageDiagnostic: ({ result }) => {
    process.stdout.write(`${JSON.stringify({ event: "telegram_business_message", result })}\n`);
  },
  businessChatAiLiveRequestsEnabled: process.env.AI_CHAT_LIVE_REQUESTS_ENABLED === "true",
  ...(repository === undefined ? {} : { repository }),
  ...(botToken === undefined ? {} : { botToken }),
  sessionPersistenceAvailable: pool !== undefined
});

if (pool !== undefined) {
  server.on("close", () => {
    if (privacyCleanupTimer !== undefined) clearInterval(privacyCleanupTimer);
    stopWorkspaceEventWorker?.();
    void pool.end();
  });
}

server.listen(port, host);
