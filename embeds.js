const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

/**
 * Build the task notification embed + claim button
 */
function buildTaskEmbed(task) {
  const typeEmoji = task.type === 'post' ? '📝' : '💬';
  const typeLabel = task.type === 'post' ? 'Post Campaign' : 'Comment Campaign';

  const embed = new EmbedBuilder()
    .setColor(0xE8441A) // Redwire brand orange-red
    .setTitle(`${typeEmoji} New Task Available — ${task.title || task.id}`)
    .setDescription(task.description || 'No description provided.')
    .addFields(
      { name: '🏷️ Type', value: typeLabel, inline: true },
      { name: '💰 Pay Per Post', value: task.pay ? `₹${task.pay}` : 'See details', inline: true },
      { name: '📊 Slots', value: task.slots ? `${task.slots} available` : 'Open', inline: true },
    );

  if (task.subreddit) {
    embed.addFields({ name: '📍 Subreddit', value: `r/${task.subreddit}`, inline: true });
  }

  if (task.deadline) {
    const deadlineTs = Math.floor(new Date(task.deadline).getTime() / 1000);
    embed.addFields({ name: '⏰ Deadline', value: `<t:${deadlineTs}:R>`, inline: true });
  }

  if (task.requirements) {
    embed.addFields({ name: '📋 Requirements', value: task.requirements });
  }

  embed
    .setFooter({ text: `Task ID: ${task.id} • Redwire Operator Network` })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`claim_task:${task.id}`)
      .setLabel('Claim Task')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('⚡')
  );

  return { embed, row };
}

/**
 * Build the claim submission modal
 */
function buildClaimModal(taskId, task) {
  const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');

  const modal = new ModalBuilder()
    .setCustomId(`submit_claim:${taskId}`)
    .setTitle(`Submit Post — ${task.title || taskId}`);

  const linkInput = new TextInputBuilder()
    .setCustomId('post_link')
    .setLabel('Reddit Post / Comment Link')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('https://reddit.com/r/...')
    .setRequired(true);

  const noteInput = new TextInputBuilder()
    .setCustomId('note')
    .setLabel('Note (optional)')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(300);

  modal.addComponents(
    new ActionRowBuilder().addComponents(linkInput),
    new ActionRowBuilder().addComponents(noteInput)
  );

  return modal;
}

/**
 * Build task details embed for the claim modal context message (ephemeral)
 */
function buildTaskDetailsEmbed(task) {
  const typeEmoji = task.type === 'post' ? '📝' : '💬';

  const embed = new EmbedBuilder()
    .setColor(0xE8441A)
    .setTitle(`${typeEmoji} ${task.title || task.id}`)
    .setDescription(task.description || '')
    .setFooter({ text: 'Complete the task, then submit your Reddit link below.' });

  if (task.instructions) {
    embed.addFields({ name: '📖 Instructions', value: task.instructions });
  }

  if (task.example_post) {
    embed.addFields({ name: '✍️ Example', value: task.example_post });
  }

  embed.addFields(
    { name: '💰 Pay', value: task.pay ? `₹${task.pay}` : 'See operator', inline: true },
    { name: '🏷️ Type', value: task.type === 'post' ? 'Reddit Post' : 'Reddit Comment', inline: true }
  );

  return embed;
}

module.exports = { buildTaskEmbed, buildClaimModal, buildTaskDetailsEmbed };
