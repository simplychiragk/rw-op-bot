const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'redwire.db');

let db;

async function getDb() {
  if (db) return db;

  const SQL = await initSqlJs();

  // Ensure data directory exists
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS guilds (
      guild_id TEXT PRIMARY KEY,
      api_key TEXT NOT NULL,
      channel_id TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS posted_tasks (
      task_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      message_id TEXT,
      locked INTEGER DEFAULT 0,
      posted_at INTEGER DEFAULT (strftime('%s','now')),
      PRIMARY KEY (task_id, guild_id)
    )
  `);

  // Registered posters (Discord ID → Reddit username)
  db.run(`
    CREATE TABLE IF NOT EXISTS posters (
      discord_user_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      reddit_username TEXT NOT NULL,
      registered_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      discord_user_id TEXT NOT NULL,
      discord_username TEXT NOT NULL,
      reddit_username TEXT NOT NULL,
      post_link TEXT,
      status TEXT DEFAULT 'pending',
      claimed_at INTEGER DEFAULT (strftime('%s','now')),
      verified_at INTEGER
    )
  `);

  save();
  return db;
}

function save() {
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

// Guild config
async function setGuildConfig(guildId, apiKey) {
  const d = await getDb();
  d.run(
    `INSERT INTO guilds (guild_id, api_key) VALUES (?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET api_key = excluded.api_key`,
    [guildId, apiKey]
  );
  save();
}

async function setGuildChannel(guildId, channelId) {
  const d = await getDb();
  d.run(`UPDATE guilds SET channel_id = ? WHERE guild_id = ?`, [channelId, guildId]);
  save();
}

async function getGuildConfig(guildId) {
  const d = await getDb();
  const stmt = d.prepare(`SELECT * FROM guilds WHERE guild_id = ?`);
  stmt.bind([guildId]);
  if (stmt.step()) {
    const row = stmt.getAsObject();
    stmt.free();
    return row;
  }
  stmt.free();
  return null;
}

async function getAllGuilds() {
  const d = await getDb();
  const results = d.exec(`SELECT * FROM guilds WHERE channel_id IS NOT NULL`);
  if (!results.length) return [];
  const { columns, values } = results[0];
  return values.map(row => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
}

// Task tracking
async function markTaskPosted(taskId, guildId, messageId) {
  const d = await getDb();
  d.run(
    `INSERT OR IGNORE INTO posted_tasks (task_id, guild_id, message_id) VALUES (?, ?, ?)`,
    [taskId, guildId, messageId]
  );
  save();
}

async function isTaskPosted(taskId, guildId) {
  const d = await getDb();
  const stmt = d.prepare(`SELECT 1 FROM posted_tasks WHERE task_id = ? AND guild_id = ?`);
  stmt.bind([taskId, guildId]);
  const exists = stmt.step();
  stmt.free();
  return exists;
}

async function getPostedTask(taskId, guildId) {
  const d = await getDb();
  const stmt = d.prepare(`SELECT * FROM posted_tasks WHERE task_id = ? AND guild_id = ?`);
  stmt.bind([taskId, guildId]);
  if (stmt.step()) {
    const row = stmt.getAsObject();
    stmt.free();
    return row;
  }
  stmt.free();
  return null;
}

// Poster registration
async function registerPoster(discordUserId, guildId, redditUsername) {
  const d = await getDb();
  d.run(
    `INSERT INTO posters (discord_user_id, guild_id, reddit_username) VALUES (?, ?, ?)
     ON CONFLICT(discord_user_id) DO UPDATE SET reddit_username = excluded.reddit_username, guild_id = excluded.guild_id`,
    [discordUserId, guildId, redditUsername]
  );
  save();
}

async function getPoster(discordUserId) {
  const d = await getDb();
  const stmt = d.prepare(`SELECT * FROM posters WHERE discord_user_id = ?`);
  stmt.bind([discordUserId]);
  if (stmt.step()) {
    const row = stmt.getAsObject();
    stmt.free();
    return row;
  }
  stmt.free();
  return null;
}

// Task lock — marks a task as claimed so no one else can take it
async function lockTask(taskId, guildId) {
  const d = await getDb();
  d.run(`UPDATE posted_tasks SET locked = 1 WHERE task_id = ? AND guild_id = ?`, [taskId, guildId]);
  save();
}

async function unlockTask(taskId, guildId) {
  const d = await getDb();
  d.run(`UPDATE posted_tasks SET locked = 0 WHERE task_id = ? AND guild_id = ?`, [taskId, guildId]);
  save();
}

async function isTaskLocked(taskId, guildId) {
  const d = await getDb();
  const stmt = d.prepare(`SELECT locked FROM posted_tasks WHERE task_id = ? AND guild_id = ?`);
  stmt.bind([taskId, guildId]);
  if (stmt.step()) {
    const row = stmt.getAsObject();
    stmt.free();
    return !!row.locked;
  }
  stmt.free();
  return false;
}

// Claims
async function createClaim(taskId, guildId, discordUserId, discordUsername, redditUsername, postLink) {
  const d = await getDb();
  d.run(
    `INSERT INTO claims (task_id, guild_id, discord_user_id, discord_username, reddit_username, post_link, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    [taskId, guildId, discordUserId, discordUsername, redditUsername, postLink]
  );
  save();
}

async function updateClaimStatus(taskId, discordUserId, status) {
  const d = await getDb();
  d.run(
    `UPDATE claims SET status = ?, verified_at = strftime('%s','now')
     WHERE task_id = ? AND discord_user_id = ? AND status = 'pending'`,
    [status, taskId, discordUserId]
  );
  save();
}

async function hasPendingClaim(taskId, discordUserId) {
  const d = await getDb();
  const stmt = d.prepare(
    `SELECT 1 FROM claims WHERE task_id = ? AND discord_user_id = ? AND status IN ('pending','verified')`
  );
  stmt.bind([taskId, discordUserId]);
  const exists = stmt.step();
  stmt.free();
  return exists;
}

module.exports = {
  getDb, save,
  setGuildConfig, setGuildChannel, getGuildConfig, getAllGuilds,
  markTaskPosted, isTaskPosted, getPostedTask, lockTask, unlockTask, isTaskLocked,
  registerPoster, getPoster,
  createClaim, updateClaimStatus, hasPendingClaim
};
