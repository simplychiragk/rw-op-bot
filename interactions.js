const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('./db');
const { getTaskDetails, submitClaim } = require('./redwireApi');
const { buildClaimModal, buildTaskDetailsEmbed, buildTaskEmbed } = require('./embeds');
const { verifyRedditAccount } = require('./sylvia');

async function handleInteraction(interaction) {

  // ── Button: Claim Task ────────────────────────────────────────────────────
  if (interaction.isButton() && interaction.customId.startsWith('claim_task:')) {
    const taskId = interaction.customId.split(':')[1];
    const guildId = interaction.guildId;

    const guild = await db.getGuildConfig(guildId);
    if (!guild) {
      return interaction.reply({ content: '❌ Bot not configured.', ephemeral: true });
    }

    // 1. Check task isn't already locked
    const locked = await db.isTaskLocked(taskId, guildId);
    if (locked) {
      return interaction.reply({
        content: '⚠️ This task was just claimed by someone else.',
        ephemeral: true
      });
    }

    // 2. Check poster is registered
    const poster = await db.getPoster(interaction.user.id);
    if (!poster) {
      return interaction.reply({
        content: '❌ You need to register your Reddit account first.\nRun `/register <your_reddit_username>`',
        ephemeral: true
      });
    }

    // 3. Re-verify Reddit account via Sylvia
    await interaction.deferReply({ ephemeral: true });

    const verification = await verifyRedditAccount(poster.reddit_username);
    if (!verification.ok) {
      const embed = new EmbedBuilder()
        .setColor(0xFF4444)
        .setTitle('❌ Account No Longer Meets Requirements')
        .setDescription(`u/${poster.reddit_username} failed re-verification:\n\`\`\`${verification.reason}\`\`\``)
        .setFooter({ text: 'Fix your account standing and try again.' });
      return interaction.editReply({ embeds: [embed] });
    }

    // 4. Fetch full task details and show them + a Submit button
    let task;
    try {
      task = await getTaskDetails(taskId, guild.api_key);
    } catch {
      return interaction.editReply({ content: '❌ Could not fetch task details. Try again shortly.' });
    }

    const detailsEmbed = buildTaskDetailsEmbed(task);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`open_modal:${taskId}`)
        .setLabel('Submit My Post Link')
        .setStyle(ButtonStyle.Success)
        .setEmoji('🔗')
    );

    return interaction.editReply({ embeds: [detailsEmbed], components: [row] });
  }

  // ── Button: Open Submit Modal ─────────────────────────────────────────────
  if (interaction.isButton() && interaction.customId.startsWith('open_modal:')) {
    const taskId = interaction.customId.split(':')[1];
    const guildId = interaction.guildId;

    // Race condition guard
    const locked = await db.isTaskLocked(taskId, guildId);
    if (locked) {
      return interaction.reply({
        content: '⚠️ This task was just claimed by someone else.',
        ephemeral: true
      });
    }

    const guild = await db.getGuildConfig(guildId);
    let task;
    try {
      task = await getTaskDetails(taskId, guild.api_key);
    } catch {
      return interaction.reply({ content: '❌ Could not load task. Try again.', ephemeral: true });
    }

    return interaction.showModal(buildClaimModal(taskId, task));
  }

  // ── Modal Submit: Submit Claim ────────────────────────────────────────────
  if (interaction.isModalSubmit() && interaction.customId.startsWith('submit_claim:')) {
    await interaction.deferReply({ ephemeral: true });

    const taskId = interaction.customId.split(':')[1];
    const guildId = interaction.guildId;
    const postLink = interaction.fields.getTextInputValue('post_link').trim();
    const userId = interaction.user.id;
    const username = interaction.user.tag;

    const guild = await db.getGuildConfig(guildId);
    if (!guild) return interaction.editReply({ content: '❌ Bot not configured.' });

    const poster = await db.getPoster(userId);
    if (!poster) {
      return interaction.editReply({ content: '❌ You are not registered. Run `/register` first.' });
    }

    // Final lock check before committing
    const locked = await db.isTaskLocked(taskId, guildId);
    if (locked) {
      return interaction.editReply({ content: '⚠️ Someone else claimed this task just before you.' });
    }

    if (!postLink.startsWith('https://') || !postLink.includes('reddit.com')) {
      return interaction.editReply({
        content: '❌ That doesn\'t look like a valid Reddit URL. Paste the full link.'
      });
    }

    // Lock task immediately — taken off the board
    await db.lockTask(taskId, guildId);

    // Delete the task embed from the channel
    try {
      const postedTask = await db.getPostedTask(taskId, guildId);
      if (postedTask?.message_id && guild.channel_id) {
        const channel = await interaction.client.channels.fetch(guild.channel_id);
        const msg = await channel.messages.fetch(postedTask.message_id).catch(() => null);
        if (msg) await msg.delete().catch(() => {});
      }
    } catch { /* non-fatal */ }

    // Submit to Redwire for verification
    let result;
    try {
      result = await submitClaim(taskId, guild.api_key, userId, username, postLink);
    } catch {
      await db.unlockTask(taskId, guildId);
      return interaction.editReply({ content: '❌ Could not reach Redwire. Task is back on the board.' });
    }

    if (result.ok) {
      await db.createClaim(taskId, guildId, userId, username, poster.reddit_username, postLink);

      const embed = new EmbedBuilder()
        .setColor(0x00C851)
        .setTitle('✅ Post Submitted!')
        .setDescription('Your link has been sent to Redwire for verification.')
        .addFields(
          { name: '🔗 Link', value: postLink },
          { name: '📋 Task', value: taskId, inline: true },
          { name: '⏳ Status', value: 'Verifying...', inline: true }
        )
        .setFooter({ text: `u/${poster.reddit_username} • ${username}` })
        .setTimestamp();

      return interaction.editReply({ embeds: [embed] });

    } else {
      // Verification failed — unlock and repost task to board
      await db.unlockTask(taskId, guildId);

      try {
        const task = await getTaskDetails(taskId, guild.api_key);
        const { embed: taskEmbed, row: taskRow } = buildTaskEmbed(task);
        const channel = await interaction.client.channels.fetch(guild.channel_id);
        const newMsg = await channel.send({ embeds: [taskEmbed], components: [taskRow] });
        await db.markTaskPosted(taskId, guildId, newMsg.id);
      } catch { /* non-fatal */ }

      const reason = result.data?.message || result.data?.error || `Error ${result.status}`;
      const embed = new EmbedBuilder()
        .setColor(0xFF4444)
        .setTitle('❌ Post Rejected by Redwire')
        .setDescription(`\`\`\`${reason}\`\`\``)
        .setFooter({ text: 'The task has been returned to the board.' });

      return interaction.editReply({ embeds: [embed] });
    }
  }
}

module.exports = { handleInteraction };
