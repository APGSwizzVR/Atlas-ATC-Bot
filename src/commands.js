import { SlashCommandBuilder, ChannelType, PermissionFlagsBits } from 'discord.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('claim')
    .setDescription('Claim an ATC frequency or join its waiting queue.')
    .addChannelOption((option) => option.setName('vc')
      .setDescription('The ATC voice channel / frequency you want to control.')
      .addChannelTypes(ChannelType.GuildVoice).setRequired(true)),
  new SlashCommandBuilder().setName('end').setDescription('End your active ATC session or leave a waiting queue.'),
  new SlashCommandBuilder().setName('atc-refresh')
    .setDescription('Refresh the ATC queue and online controller displays.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map((command) => command.toJSON());