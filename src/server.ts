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
const server = createAppServer({
  webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? "",
  botUsername: process.env.TELEGRAM_BOT_USERNAME ?? "example_business_bot",
  marketingGenerator: createMarketingCampaignGeneratorFromEnvironment(),
  ...(pool === undefined ? {} : { repository: createPostgresTenantRepository(pool) }),
  ...(botToken === undefined ? {} : { botToken }),
  sessionPersistenceAvailable: pool !== undefined
});

if (pool !== undefined) {
  server.on("close", () => { void pool.end(); });
}

server.listen(port, host);
