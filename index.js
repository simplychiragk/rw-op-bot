require('dotenv').config();

const { Client, GatewayIntentBits, REST, Routes, Collection } = require('discord.js');
const commands = require('./src/commands');
const { handleInteraction } = require('./src/interactions');
const { createWebhookServer } = require('./src/webhook');

// ── Discord Client ────────────────────────────────────────────────────────────
const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// Load commands into a collection
client.commands = new Collection();
for (const cmd of commands) {
  client.commands.set(cmd.data.name, cmd);
}

// ── Ready ─────────────────────────────────────────────────────────────────────
client.once('ready', async () => {
  console.log(`✅ Logged in as ${client.user.tag}`);

  // Register slash commands globally
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands.map(c => c.data.toJSON()) }
    );
    console.log('✅ Slash commands registered globally');
  } catch (err) {
    console.error('❌ Failed to register commands:', err);
  }

  // Start webhook server
  const app = createWebhookServer(client);
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`✅ Webhook server listening on port ${PORT}`);
  });
});

// ── Interactions ──────────────────────────────────────────────────────────────
client.on('interactionCreate', async interaction => {
  // Slash commands
  if (interaction.isChatInputCommand()) {
    const cmd = client.commands.get(interaction.commandName);
    if (!cmd) return;
    try {
      await cmd.execute(interaction);
    } catch (err) {
      console.error(`Command error [${interaction.commandName}]:`, err);
      const reply = { content: '❌ Something went wrong.', ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        interaction.editReply(reply).catch(() => {});
      } else {
        interaction.reply(reply).catch(() => {});
      }
    }
    return;
  }

  // Buttons + Modals
  try {
    await handleInteraction(interaction);
  } catch (err) {
    console.error('Interaction error:', err);
  }
});

// ── Login ─────────────────────────────────────────────────────────────────────
client.login(process.env.DISCORD_TOKEN);
