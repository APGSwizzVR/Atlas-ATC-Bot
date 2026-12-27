import { EmbedBuilder } from 'discord.js';
import { getAllFrequencies, getQueue } from './database.js';

export function buildQueueEmbed() {
  const frequencies = getAllFrequencies();
  const embed = new EmbedBuilder()
    .setColor(0x14264B)
    .setTitle('ATLAS FS AVIATION | ATC FREQUENCY QUEUE')
    .setDescription('Live controller availability and waiting lists.')
    .setTimestamp()
    .setFooter({ text: 'Atlas FS Aviation • Updates automatically' });

  if (!frequencies.length) {
    embed.addFields({ name: 'No frequencies registered', value: 'Controllers can register a frequency using /claim.' });
    return embed;
  }
  for (const frequency of frequencies) {
    const queue = getQueue(frequency.channel_id);
    const active = frequency.controller_id ? `<@${frequency.controller_id}>` : 'Available';
    const queueText = queue.length ? queue.map((item, index) => `${index + 1}. <@${item.user_id}>`).join('\n') : 'Nobody waiting';
    embed.addFields({
      name: frequency.channel_name,
      value: `**Status:** ${frequency.controller_id ? '🟢 Active' : '⚪ Available'}\n**Controller:** ${active}\n**Waiting queue (${queue.length}):**\n${queueText}`,
      inline: true
    });
  }
  return embed;
}

export function buildOnlineEmbed() {
  const active = getAllFrequencies().filter((frequency) => frequency.controller_id);
  return new EmbedBuilder()
    .setColor(active.length ? 0x2ECC71 : 0x747F8D)
    .setTitle('ATLAS FS AVIATION | ONLINE ATC')
    .setDescription(active.length
      ? active.map((frequency) => `🟢 **${frequency.channel_name}** — <@${frequency.controller_id}>`).join('\n')
      : 'No controllers are currently online.')
    .setTimestamp()
    .setFooter({ text: `${active.length} active position(s) • Atlas FS Aviation` });
}

async function upsertMessage(client, channelId, title, embed) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.messages) {
    console.error(`Dashboard channel unavailable: ${channelId}`);
    return;
  }
  const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null);
  const existing = recent?.find((message) => message.author.id === client.user.id && message.embeds[0]?.title === title);
  if (existing) await existing.edit({ embeds: [embed] }).catch(console.error);
  else await channel.send({ embeds: [embed] }).catch(console.error);
}

export async function refreshDashboards(client) {
  await Promise.all([
    upsertMessage(client, process.env.QUEUE_CHANNEL_ID, 'ATLAS FS AVIATION | ATC FREQUENCY QUEUE', buildQueueEmbed()),
    upsertMessage(client, process.env.ONLINE_ATC_CHANNEL_ID, 'ATLAS FS AVIATION | ONLINE ATC', buildOnlineEmbed())
  ]);
}