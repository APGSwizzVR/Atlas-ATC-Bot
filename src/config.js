import 'dotenv/config';

const required = ['DISCORD_TOKEN', 'CLIENT_ID', 'GUILD_ID', 'CONTROLLER_ROLE_ID', 'QUEUE_CHANNEL_ID', 'ONLINE_ATC_CHANNEL_ID'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

export const config = Object.freeze({
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID,
  controllerRoleId: process.env.CONTROLLER_ROLE_ID,
  queueChannelId: process.env.QUEUE_CHANNEL_ID,
  onlineChannelId: process.env.ONLINE_ATC_CHANNEL_ID,
  disconnectGraceMs: 5 * 60 * 1000,
  databasePath: process.env.DATABASE_PATH || './data/atlas-atc.sqlite'
});