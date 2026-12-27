import { Client, GatewayIntentBits, Events, PermissionFlagsBits, MessageFlags, ChannelType } from 'discord.js';
import { config } from './config.js';
import { claimFrequency, getAllFrequencies, getFrequency, getQueuePosition, getUserAssignment, releaseFrequency, removeFromQueue, syncFrequencies } from './database.js';
import { refreshDashboards } from './embeds.js';

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers] });
const disconnectTimers = new Map();
let refreshing = false;
function log(...args) { console.log(new Date().toISOString(), ...args); }

function discoverFrequencies(guild) {
  const channels = [...guild.channels.cache.values()]
    .filter((c) => [ChannelType.GuildVoice, ChannelType.GuildStageVoice].includes(c.type) && !/unicom/i.test(c.name))
    .map((c) => ({ id: c.id, name: c.name, categoryName: c.parent?.name || 'Other Frequencies' }));
  syncFrequencies(channels);
  log('Discovered ' + channels.length + ' ATC frequencies; UNICOM excluded.');
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try { await refreshDashboards(client); } finally { refreshing = false; }
}
async function rescanAndRefresh() {
  const guild = client.guilds.cache.get(config.guildId);
  if (guild) { await guild.channels.fetch(); discoverFrequencies(guild); }
  await refresh();
}
async function setVoiceStatus(channelId, status) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isVoiceBased()) return;
  const response = await fetch('https://discord.com/api/v10/channels/' + channelId + '/voice-status', {
    method: 'PUT',
    headers: { Authorization: 'Bot ' + config.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: status.slice(0, 500) })
  });
  if (!response.ok) log('Voice status update failed: ' + response.status + ' ' + await response.text().catch(() => ''));
}
async function updateVoiceStatus(channelId) {
  const f = getFrequency(channelId);
  if (!f) return;
  if (!f.controller_id) return setVoiceStatus(channelId, '');
  const user = await client.users.fetch(f.controller_id).catch(() => null);
  await setVoiceStatus(channelId, f.channel_name + ' - @' + (user?.username || f.controller_id));
}
async function notifyNextController(userId, channelId) {
  if (!userId) return;
  const user = await client.users.fetch(userId).catch(() => null);
  if (!user) return;
  try { await user.send({ content: 'You can now join <#' + channelId + '> and take over the ATC frequency.' }); }
  catch { log('Could not DM promoted controller ' + userId); }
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
  const old = disconnectTimers.get(channelId);
  if (old) clearTimeout(old);
  const timer = setTimeout(async () => {
    const current = getFrequency(channelId);
    if (!current || current.controller_id !== userId) return;
    const guild = client.guilds.cache.get(config.guildId);
    const member = await guild?.members.fetch(userId).catch(() => null);
    if (member?.voice?.channelId === channelId) { disconnectTimers.delete(channelId); return; }
    log('Disconnect grace expired for ' + userId + ' at ' + current.channel_name);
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
  log('Logged in as ' + readyClient.user.tag);
  const guild = client.guilds.cache.get(config.guildId);
  if (!guild) { log('Configured guild not available: ' + config.guildId); return; }
  await guild.channels.fetch();
  discoverFrequencies(guild);
  await refresh();
  for (const f of getAllFrequencies()) {
    await updateVoiceStatus(f.channel_id);
    if (!f.controller_id) continue;
    const member = await guild.members.fetch(f.controller_id).catch(() => null);
    if (member?.voice?.channelId !== f.channel_id) scheduleDisconnectExpiry(f.channel_id, f.controller_id);
  }
});
client.on(Events.ChannelCreate, async (c) => { if (c.guildId === config.guildId) await rescanAndRefresh(); });
client.on(Events.ChannelUpdate, async (_old, c) => { if (c.guildId === config.guildId) await rescanAndRefresh(); });
client.on(Events.ChannelDelete, async (c) => { if (c.guildId === config.guildId) await rescanAndRefresh(); });

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === 'atc-refresh') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
        return interaction.reply({ content: 'You need Manage Server permission.', flags: MessageFlags.Ephemeral });
      await rescanAndRefresh();
      return interaction.reply({ content: 'Atlas FS Network display refreshed.', flags: MessageFlags.Ephemeral });
    }
    if (!await requireController(interaction)) return;

    if (interaction.commandName === 'claim') {
      const vc = interaction.options.getChannel('vc', true);
      if (/unicom/i.test(vc.name))
        return interaction.reply({ content: 'UNICOM is not a claimable ATC frequency.', flags: MessageFlags.Ephemeral });
      const result = claimFrequency(vc.id, vc.name, interaction.user.id, vc.parent?.name || 'Other Frequencies');
      if (result.result === 'already_assigned') {
        const a = result.assignment;
        const msg = a.type === 'active'
          ? 'You are already controlling **' + a.frequency.channel_name + '**.'
          : 'You are already waiting in the queue for **' + a.frequency.channel_name + '**. Use /end to leave it.';
        return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
      }
      if (result.result === 'active') {
        await updateVoiceStatus(vc.id);
        await refresh();
        return interaction.reply({
          content: '<@' + interaction.user.id + '> You are now the active controller for **' + vc.name + '**. Join <#' + vc.id + '>.',
          flags: MessageFlags.Ephemeral
        });
      }
      await refresh();
      const position = getQueuePosition(vc.id, interaction.user.id);
      return interaction.reply({
        content: '<@' + interaction.user.id + '> You are now in queue! Place in Queue: **' + position + '**',
        flags: MessageFlags.Ephemeral
      });
    }

    if (interaction.commandName === 'end') {
      const assignment = getUserAssignment(interaction.user.id);
      if (!assignment) return interaction.reply({ content: 'You do not have an active ATC session or queue position.', flags: MessageFlags.Ephemeral });
      if (assignment.type === 'queued') {
        removeFromQueue(interaction.user.id);
        await refresh();
        return interaction.reply({ content: 'You have left the queue for **' + assignment.frequency.channel_name + '**.', flags: MessageFlags.Ephemeral });
      }
      await promoteOrRelease(assignment.frequency.channel_id, interaction.user.id);
      return interaction.reply({ content: 'Your controlling session at **' + assignment.frequency.channel_name + '** has ended.', flags: MessageFlags.Ephemeral });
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
  const active = getAllFrequencies().find((f) => f.controller_id === userId);
  if (!active) return;
  const timer = disconnectTimers.get(active.channel_id);
  if (newState.channelId === active.channel_id) {
    if (timer) { clearTimeout(timer); disconnectTimers.delete(active.channel_id); }
    return;
  }
  if (oldState.channelId === active.channel_id && newState.channelId !== active.channel_id)
    scheduleDisconnectExpiry(active.channel_id, userId);
});

process.on('unhandledRejection', (error) => log('Unhandled rejection:', error));
process.on('uncaughtException', (error) => { log('Uncaught exception:', error); process.exit(1); });
client.login(config.token);
