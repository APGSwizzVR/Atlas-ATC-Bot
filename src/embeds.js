import { ContainerBuilder, TextDisplayBuilder, MessageFlags } from 'discord.js';
import { getAllFrequencies, getQueue } from './database.js';

const OLD_QUEUE_TITLE = 'ATLAS FS AVIATION | ATC FREQUENCY QUEUE';
const OLD_ONLINE_TITLE = 'ATLAS FS AVIATION | ONLINE ATC';

function buildOnlineComponents() {
  const frequencies = getAllFrequencies().filter((f) => !/unicom/i.test(f.channel_name));
  const groups = new Map();
  for (const f of frequencies) {
    const category = f.category_name || 'Other Frequencies';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(f);
  }

  const lines = ['## 🎙️ Atlas FS Network', '', '**Online Controllers:**', ''];
  if (!frequencies.length) lines.push('*No ATC frequencies found. Voice channels will appear here automatically.*');
  for (const [category, items] of groups) {
    lines.push('**' + category + '**');
    for (const f of items) {
      const count = getQueue(f.channel_id).length;
      const controller = f.controller_id ? '<@' + f.controller_id + '>' : '*Unstaffed*';
      lines.push('> `' + f.channel_name + '` : ' + controller + (count ? ' (' + count + ' queued)' : ''));
    }
    lines.push('');
  }
  lines.push('-# Atlas FS Network • Updated <t:' + Math.floor(Date.now() / 1000) + ':t>');

  const pages = [];
  let page = '';
  for (const line of lines) {
    const next = page ? page + '\n' + line : line;
    if (next.length > 3900 && page) { pages.push(page); page = line; }
    else page = next;
  }
  if (page) pages.push(page);
  return pages.map((content) => new ContainerBuilder().setAccentColor(0x22194D)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(content)));
}

async function clearOldQueueDashboard(client) {
  const id = process.env.QUEUE_CHANNEL_ID;
  if (!id) return;
  const channel = await client.channels.fetch(id).catch(() => null);
  if (!channel?.isTextBased() || !channel.messages) return;
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const old = recent?.filter((m) => m.author.id === client.user.id && m.embeds.some((e) => e.title === OLD_QUEUE_TITLE)) || [];
  for (const message of old.values()) await message.delete().catch(console.error);
}

async function upsertOnlineMessage(client, components) {
  const channel = await client.channels.fetch(process.env.ONLINE_ATC_CHANNEL_ID).catch(() => null);
  if (!channel?.isTextBased() || !channel.messages) {
    console.error('Online ATC channel unavailable: ' + process.env.ONLINE_ATC_CHANNEL_ID);
    return;
  }
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const existing = recent?.find((m) => m.author.id === client.user.id &&
    (m.embeds.some((e) => e.title === OLD_ONLINE_TITLE) || m.components.length > 0 || m.content.includes('Atlas FS Network')));
  const payload = { content: null, embeds: [], components, flags: MessageFlags.IsComponentsV2 };
  if (existing) await existing.edit(payload).catch(async (error) => {
    console.error('Could not edit old ATC dashboard; sending replacement.', error);
    await channel.send(payload).catch(console.error);
  });
  else await channel.send(payload).catch(console.error);
}

export async function refreshDashboards(client) {
  await clearOldQueueDashboard(client);
  await upsertOnlineMessage(client, buildOnlineComponents());
}
