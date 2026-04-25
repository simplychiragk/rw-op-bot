const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const db = require('./db');
const { validateApiKey } = require('./redwireApi');
const { verifyRedditAccount } = require('./sylvia');

const commands = [
  // /register
  {
    data: new SlashCommandBuilder()
      .setName('register')
      .setDescription('Link your Reddit account to start claiming tasks')
      .addStringOption(opt =>
        opt.setName('reddit_username')
          .setDescription('Your Reddit username (without u/)')
          .setRequired(true)
      ),

    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });

      const redditUsername = interaction.options.getString('reddit_username').replace(/^u\//, '');
      const guild = await db.getGuildConfig(interaction.guildId);

      if (!guild) {
        return interaction.editReply({ content: '❌ This server is not set up yet.' });
      }

      // Verify via Sylvia
      const verification = await verifyRedditAccount(redditUsername);

      if (!verification.ok) {
        const embed = new EmbedBuilder()
          .setColor(0xFF4444)
          .setTitle('❌ Account Does Not Meet Requirements')
          .setDescription(`u/${redditUsername} failed verification:\n\`\`\`${verification.reason}\`\`\``)
          .addFields(
            { name: 'Requirements', value: '• Account 30+ days old\n• 100+ post karma\n• 100+ comment karma' }
          )
          .setFooter({ text: 'Build up your account and try again.' });

        return interaction.editReply({ embeds: [embed] });
      }

      // Save registration
      await db.registerPoster(interaction.user.id, interaction.guildId, redditUsername);

      const embed = new EmbedBuilder()
        .setColor(0x00C851)
        .setTitle('✅ Reddit Account Registered!')
        .setDescription(`u/${redditUsername} is verified and linked to your Discord account.`)
        .setFooter({ text: 'Your Reddit account will be re-checked each time you claim a task.' });

      return interaction.editReply({ embeds: [embed] });
    }
  },
  // /setup
  {
    data: new SlashCommandBuilder()
      .setName('setup')
      .setDescription('Connect this Discord server to your Redwire operator account')
      .addStringOption(opt =>
        opt.setName('api_key')
          .setDescription('Your Redwire Operator API key')
          .setRequired(true)
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });

      const apiKey = interaction.options.getString('api_key');
      const guildId = interaction.guildId;

      // Validate key with Redwire
      const valid = await validateApiKey(apiKey);
      if (!valid) {
        return interaction.editReply({
          content: '❌ Invalid API key. Check your Redwire operator dashboard and try again.'
        });
      }

      await db.setGuildConfig(guildId, apiKey);

      return interaction.editReply({
        content: '✅ **Server linked to Redwire!**\n\nNow run `/setchannel` to choose which channel gets task notifications.'
      });
    }
  },

  // /setchannel
  {
    data: new SlashCommandBuilder()
      .setName('setchannel')
      .setDescription('Set the channel where new task notifications will be posted')
      .addChannelOption(opt =>
        opt.setName('channel')
          .setDescription('The tasks channel')
          .setRequired(true)
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });

      const guild = await db.getGuildConfig(interaction.guildId);
      if (!guild) {
        return interaction.editReply({
          content: '❌ Run `/setup` first to link this server to Redwire.'
        });
      }

      const channel = interaction.options.getChannel('channel');
      await db.setGuildChannel(interaction.guildId, channel.id);

      return interaction.editReply({
        content: `✅ Task notifications will now be sent to <#${channel.id}>.`
      });
    }
  },

  // /status
  {
    data: new SlashCommandBuilder()
      .setName('status')
      .setDescription('Check the bot configuration for this server')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });

      const guild = await db.getGuildConfig(interaction.guildId);
      if (!guild) {
        return interaction.editReply({
          content: '❌ This server is not set up yet. Run `/setup` to get started.'
        });
      }

      const embed = new EmbedBuilder()
        .setColor(0x00C851)
        .setTitle('✅ Redwire Bot Status')
        .addFields(
          { name: 'API Key', value: `\`${guild.api_key.slice(0, 6)}...${guild.api_key.slice(-4)}\``, inline: true },
          { name: 'Tasks Channel', value: guild.channel_id ? `<#${guild.channel_id}>` : '⚠️ Not set — run `/setchannel`', inline: true }
        )
        .setFooter({ text: 'Redwire Operator Network' })
        .setTimestamp();

      return interaction.editReply({ embeds: [embed] });
    }
  }
];

module.exports = commands;
