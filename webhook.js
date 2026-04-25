const express = require('express');
const crypto = require('crypto');
const db = require('./db');
const { buildTaskEmbed } = require('./embeds');

function createWebhookServer(client) {
  const app = express();
  app.use(express.json());

  /**
   * POST /webhook/task
   * 
   * Redwire calls this when a new task goes live.
   * 
   * Expected body:
   * {
   *   task: {
   *     id: string,
   *     title: string,
   *     type: 'post' | 'comment',
   *     description: string,
   *     instructions: string,
   *     subreddit: string,
   *     pay: number,
   *     slots: number,
   *     deadline: string (ISO date),
   *     requirements: string,
   *     example_post: string
   *   },
   *   // Optional: target specific guilds. If omitted, broadcasts to ALL guilds.
   *   target_guilds?: string[]
   * }
   * 
   * Headers:
   *   x-redwire-signature: HMAC-SHA256 of body using WEBHOOK_SECRET
   */
  app.post('/webhook/task', async (req, res) => {
    // Signature verification
    const secret = process.env.WEBHOOK_SECRET;
    if (secret) {
      const sig = req.headers['x-redwire-signature'];
      if (!sig) return res.status(401).json({ error: 'Missing signature' });

      const expected = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(req.body))
        .digest('hex');

      if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        return res.status(401).json({ error: 'Invalid signature' });
      }
    }

    const { task, target_guilds } = req.body;

    if (!task || !task.id) {
      return res.status(400).json({ error: 'Missing task data' });
    }

    // Get all configured guilds (or filter to target_guilds)
    let guilds = await db.getAllGuilds();
    if (target_guilds && Array.isArray(target_guilds)) {
      guilds = guilds.filter(g => target_guilds.includes(g.guild_id));
    }

    if (!guilds.length) {
      return res.status(200).json({ message: 'No guilds configured', notified: 0 });
    }

    const { embed, row } = buildTaskEmbed(task);
    let notified = 0;
    const errors = [];

    for (const guild of guilds) {
      try {
        // Don't double-post same task to same guild
        const alreadyPosted = await db.isTaskPosted(task.id, guild.guild_id);
        if (alreadyPosted) continue;

        const channel = await client.channels.fetch(guild.channel_id);
        if (!channel) {
          errors.push({ guild_id: guild.guild_id, error: 'Channel not found' });
          continue;
        }

        const msg = await channel.send({ embeds: [embed], components: [row] });
        await db.markTaskPosted(task.id, guild.guild_id, msg.id);
        notified++;
      } catch (err) {
        errors.push({ guild_id: guild.guild_id, error: err.message });
      }
    }

    return res.status(200).json({
      message: 'Webhook processed',
      notified,
      errors: errors.length ? errors : undefined
    });
  });

  // Health check
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  return app;
}

module.exports = { createWebhookServer };
