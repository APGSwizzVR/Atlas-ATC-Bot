import { EmbedBuilder } from 'discord.js';
import { getAllFrequencies, getQueue } from './database.js';

const QUEUE_TITLE = 'ATLAS FS AVIATION | ATC FREQUENCY QUEUE';

export function buildQueueEmbeds() {
  const frequencies = getAllFrequencies();
  const groups = [];
  for (let index = 0; index < frequencies.length; index += 25) {
    groups.push(frequencies.slice(index, index + 25));
  }
  if (!groups.length) groups.push([]);

  return groups.map((group, page) => {
    const embed = new EmbedBuilder()
      .setColor(0x14264B)
      .setTitle(QUEUE_TITLE)
      .setDescription('Live controller availability and waiting lists.')
      .setTimestamp()
      .setFooter({ text: `Atlas FS Aviation • Page ${page + 1}/${groups.length} • Updates automatically` });

    if (!group.length) {
      embed.addFields({ name: 'No frequencies registered', value: 'Controllers can register a frequency using /claim.' });
      return embed;
    }

    for (const frequency of group) {
      const queue = getQueue(frequency.channel_id);
      const active = frequency.controller_id ? `<@${frequency.controller_id}>` : 'Available';
      const queueText = queue.length
        ? queue.map((item, index) => `${index + 1}. <@${item.user_id}>`).join('\n').slice(0, 1000)
        : 'Nobody waiting';
      embed.addFields({
        name: frequency.channel_name.slice(0, 256),
        value: `**Status:** ${frequency.controller_id ? '🟢 Active' : '⚪ Available'}\n**Controller:** ${active}\n**Waiting queue (${queue.length}):**\n${queueText}`.slice(0, 1024),
        inline: true
      });
    }
    return embed;
  });
}

export function buildOnlineEmbed() {
  const active = getAllFrequencies().filter((frequency) => frequency.controller_id);
  const lines = active.map((frequency) => `🟢 **${frequency.channel_name}** — <@${frequency.controller_id}>`);
  const pages = [];
  let page = '';
  for (const line of lines) {
    if ((page + '\n' + line).length > 3900) {
      pages.push(page);
      page = line;
    } else {
      page = page ? page + '\n' + line : line;
    }
  }
  if (page) pages.push(page);
  if (!pages.length) pages.push('No controllers are currently online.');

  return pages.map((description, index) => new EmbedBuilder()
    .setColor(active.length ? 0x2ECC71 : 0x747F8D)
    .setTitle('ATLAS FS AVIATION | ONLINE ATC')
    .setDescription(description)
    .setTimestamp()
    .setFooter({ text: `${active.length} active position(s) • Page ${index + 1}/${pages.length} • Atlas FS Aviation` }));
}

async function upsertMessage(client, channelId, title, embeds) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.messages) {
    console.error(`Dashboard channel unavailable: ${channelId}`);
    return;
  }
  const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null);
  const existing = recent?.find((message) => message.author.id === client.user.id && message.embeds[0]?.title === title);
  if (existing) await existing.edit({ embeds }).catch(console.error);
  else await channel.send({ embeds }).catch(console.error);
}

export async function refreshDashboards(client) {
  const queueEmbeds = buildQueueEmbeds();
  const onlineEmbeds = buildOnlineEmbed();
  if (queueEmbeds.length > 10 || onlineEmbeds.length > 10) {
    console.error('Dashboard exceeds Discord ten-embed message limit; split the dashboard into multiple messages.');
    return;
  }
  await Promise.all([
    upsertMessage(client, process.env.QUEUE_CHANNEL_ID, QUEUE_TITLE, queueEmbeds),
    upsertMessage(client, process.env.ONLINE_ATC_CHANNEL_ID, 'ATLAS FS AVIATION | ONLINE ATC', onlineEmbeds)
  ]);
}
