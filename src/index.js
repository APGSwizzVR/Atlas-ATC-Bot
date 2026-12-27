import { Client, GatewayIntentBits, Events, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { config } from './config.js';
import { claimFrequency, getAllFrequencies, getFrequency, getQueue, getUserAssignment, releaseFrequency, removeFromQueue } from './database.js';
import { refreshDashboards } from './embeds.js';

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers] });
const disconnectTimers = new Map();
let refreshing = false;

function log(...args) { console.log(new Date().toISOString(), ...args); }
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try { await refreshDashboards(client); } finally { refreshing = false; }
}

async function setVoiceStatus(channelId, status) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isVoiceBased()) return;
  const response = await fetch(`https://discord.com/api/v10/channels/${channelId}/voice-status`, {
    method: 'PUT',
    headers: { Authorization: `Bot ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: status.slice(0, 500) })
  });
  if (!response.ok) log(`Voice status update failed for ${channelId}: ${response.status} ${await response.text().catch(() => '')}`);
}

async function updateVoiceStatus(channelId) {
  const frequency = getFrequency(channelId);
  if (!frequency) return;
  if (!frequency.controller_id) return setVoiceStatus(channelId, '');
  const user = await client.users.fetch(frequency.controller_id).catch(() => null);
  await setVoiceStatus(channelId, `${frequency.channel_name} - @${user?.username || frequency.controller_id}`);
}

async function notifyNextController(userId, channelId) {
  if (!userId) return;
  const user = await client.users.fetch(userId).catch(() => null);
  if (!user) return;
  try {
    await user.send({ content: `You can now join <#${channelId}> and take over the ATC frequency.` });
  } catch {
    log(`Could not DM controller ${userId}; their DMs may be closed.`);
  }
}

async function promoteOrRelease(channelId, userId) {
  const result = releaseFrequency(channelId, userId);
  if (!result) return false;
  const timer = disconnectTimers.get(channelId);
  if (timer) clearTimeout(timer);
  disconnectTimers.delete(channelId);
  await updateVoiceStatus(channelId);
  await refresh();
  if (result.nextControllerId) await notifyNextController(result.nextControllerId, channelId);
  return true;
}

function scheduleDisconnectExpiry(channelId, userId) {
  const previous = disconnectTimers.get(channelId);
  if (previous) clearTimeout(previous);
  const timer = setTimeout(async () => {
    const current = getFrequency(channelId);
    if (!current || current.controller_id !== userId) return;
    const guild = client.guilds.cache.get(config.guildId);
    const member = await guild?.members.fetch(userId).catch(() => null);
    if (member?.voice?.channelId === channelId) {
      disconnectTimers.delete(channelId);
      return;
    }
    log(`Five-minute disconnect grace expired for ${userId} at ${current.channel_name}.`);
    await promoteOrRelease(channelId, userId);
  }, config.disconnectGraceMs);
  disconnectTimers.set(channelId, timer);
}

async function requireController(interaction) {
  const member = await interaction.guild.members.fetch(interaction.user.id);
  if (!member.roles.cache.has(config.controllerRoleId)) {
    await interaction.reply({ content: 'You need the **Controller** role to use this command.', flags: MessageFlags.Ephemeral });
    return false;
  }
  return true;
}

client.once(Events.ClientReady, async (readyClient) => {
  log(`Logged in as ${readyClient.user.tag}`);
  await refresh();
  const guild = client.guilds.cache.get(config.guildId);
  for (const frequency of getAllFrequencies()) {
    await updateVoiceStatus(frequency.channel_id);
    if (!frequency.controller_id) continue;
    const member = await guild?.members.fetch(frequency.controller_id).catch(() => null);
    if (member?.voice?.channelId !== frequency.channel_id) scheduleDisconnectExpiry(frequency.channel_id, frequency.controller_id);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === 'atc-refresh') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'You need Manage Server permission.', flags: MessageFlags.Ephemeral });
      }
      await refresh();
      return interaction.reply({ content: 'ATC dashboards refreshed.', flags: MessageFlags.Ephemeral });
    }
    if (!await requireController(interaction)) return;

    if (interaction.commandName === 'claim') {
      const voiceChannel = interaction.options.getChannel('vc', true);
      const result = claimFrequency(voiceChannel.id, voiceChannel.name, interaction.user.id);
      if (result.result === 'already_assigned') {
        const assignment = result.assignment;
        const message = assignment.type === 'active'
          ? `You are already controlling **${assignment.frequency.channel_name}**.`
          : `You are already waiting in the queue for **${assignment.frequency.channel_name}**. Use /end to leave it.`;
        return interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
      }
      if (result.result === 'active') {
        await updateVoiceStatus(voiceChannel.id);
        await refresh();
        return interaction.reply({
          content: `You are now the active controller for **${voiceChannel.name}**. Join <#${voiceChannel.id}>.\nVoice status: **${voiceChannel.name} - @${interaction.user.username}**`,
          flags: MessageFlags.Ephemeral
        });
      }
      await refresh();
      const position = getQueue(voiceChannel.id).findIndex((item) => item.user_id === interaction.user.id) + 1;
      return interaction.reply({ content: `**${voiceChannel.name}** is occupied. You are waiting at position **${position}**.`, flags: MessageFlags.Ephemeral });
    }

    if (interaction.commandName === 'end') {
      const assignment = getUserAssignment(interaction.user.id);
      if (!assignment) return interaction.reply({ content: 'You do not have an active ATC session or queue position.', flags: MessageFlags.Ephemeral });
      if (assignment.type === 'queued') {
        removeFromQueue(interaction.user.id);
        await refresh();
        return interaction.reply({ content: `You have left the queue for **${assignment.frequency.channel_name}**.`, flags: MessageFlags.Ephemeral });
      }
      await promoteOrRelease(assignment.frequency.channel_id, interaction.user.id);
      return interaction.reply({ content: `Your controlling session at **${assignment.frequency.channel_name}** has ended.`, flags: MessageFlags.Ephemeral });
    }
  } catch (error) {
    log('Interaction error:', error);
    const payload = { content: 'An unexpected error occurred. Check the bot logs.', flags: MessageFlags.Ephemeral };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  if (oldState.guild.id !== config.guildId) return;
  const userId = newState.id;
  const active = getAllFrequencies().find((frequency) => frequency.controller_id === userId);
  if (!active) return;
  const timer = disconnectTimers.get(active.channel_id);
  if (newState.channelId === active.channel_id) {
    if (timer) {
      clearTimeout(timer);
      disconnectTimers.delete(active.channel_id);
      log(`Controller ${userId} returned to ${active.channel_name}; timer cancelled.`);
    }
    return;
  }
  if (oldState.channelId === active.channel_id && newState.channelId !== active.channel_id) {
    scheduleDisconnectExpiry(active.channel_id, userId);
    log(`Controller ${userId} left ${active.channel_name}; five-minute grace period started.`);
  }
});

process.on('unhandledRejection', (error) => log('Unhandled rejection:', error));
process.on('uncaughtException', (error) => { log('Uncaught exception:', error); process.exit(1); });
client.login(config.token);