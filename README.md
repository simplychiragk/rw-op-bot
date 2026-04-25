# Redwire Operator Discord Bot

A Discord bot that turns any operator's Discord server into a full task management interface, pulling campaigns from the Redwire network. Operators run their own poster base entirely through Discord — no website needed.

---

## Architecture Overview

```
Redwire Platform
      │
      │  POST /webhook/task
      ▼
 [Bot Webhook Server]  ←── Express on port 3000
      │
      │  Broadcasts task embed to all configured guild channels
      ▼
 [Discord Server]
      │
      │  Poster clicks "Claim Task"
      ▼
 [Bot checks: registered? Sylvia verify? task locked?]
      │
      ├─ Fail → ephemeral error, task stays on board
      │
      └─ Pass → task embed deleted, poster submits Reddit link
                      │
                      ├─ Redwire OK  → task gone forever, logged
                      └─ Redwire FAIL → task reposted to board
```

---

## Features

- **One task, one poster** — task is locked and removed from board the moment a link is submitted
- **Reddit account verification** via Sylvia on every claim (30d age, 100 post karma, 100 comment karma)
- **One-time registration** — posters register their Reddit username once with `/register`
- **Task reposting** — if Redwire rejects a submission, task goes back on the board automatically
- **Multi-guild support** — one bot instance serves all operators, each with their own API key
- **Webhook dedup** — same task won't be posted twice to the same guild
- **Signed webhooks** — HMAC-SHA256 verification on incoming Redwire webhooks

---

## Setup

### 1. Create a Discord Bot

1. Go to [discord.com/developers/applications](https://discord.com/developers/applications)
2. **New Application** → **Bot** → **Reset Token** → copy the token
3. Under **Bot**, enable: `Send Messages`, `Embed Links`, `Use Slash Commands`
4. Under **OAuth2 → URL Generator**:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Send Messages`, `Embed Links`, `Manage Messages`, `Read Message History`
5. Copy the generated invite URL and add the bot to your test server

> ⚠️ **Manage Messages** is required so the bot can delete the task embed when a poster claims it.

### 2. Install & Configure

```bash
git clone <repo>
cd redwire-bot
npm install
cp .env.example .env
# Fill in all values in .env
```

### 3. Run

```bash
node index.js
```

---

## Operator Onboarding (per server)

| Step | Command | Who |
|------|---------|-----|
| 1 | `/setup <api_key>` | Admin — links server to Redwire |
| 2 | `/setchannel #tasks` | Admin — sets notification channel |
| 3 | `/status` | Admin — verify config |

---

## Poster Onboarding (per user)

```
/register <reddit_username>
```

- Sylvia verifies the account meets minimum requirements
- Reddit username is stored against their Discord ID
- Account is **re-verified on every claim**

### Minimum Requirements

| Requirement | Value |
|-------------|-------|
| Account age | 30+ days |
| Post karma | 100+ |
| Comment karma | 100+ |

---

## Full Claim Flow

```
1. Webhook arrives → task embed posted in tasks channel
2. Poster clicks [⚡ Claim Task]
   ├─ Not registered?      → "Run /register first"
   ├─ Task already locked? → "Someone else just claimed this"
   └─ Sylvia check fails?  → shows exactly which requirement failed
3. Pass → task details shown ephemerally + [🔗 Submit My Post Link] button
4. Poster clicks Submit → modal → pastes Reddit URL
5. Bot locks task + deletes embed from channel
6. Bot calls Redwire to verify post
   ├─ Verified ✅ → claim logged, task gone forever
   └─ Rejected ❌ → task unlocked + reposted to channel
```

---

## Slash Commands

### Admin
| Command | Description |
|---------|-------------|
| `/setup <api_key>` | Link server to Redwire operator account |
| `/setchannel <#channel>` | Set task notification channel |
| `/status` | View bot config |

### Poster
| Command | Description |
|---------|-------------|
| `/register <reddit_username>` | Link Reddit account (one-time) |

---

## Redwire Integration

### Webhook Endpoint

**POST** `http://your-bot-host:3000/webhook/task`

Headers:
```
Content-Type: application/json
x-redwire-signature: <HMAC-SHA256 of body using WEBHOOK_SECRET>
```

Body:
```json
{
  "task": {
    "id": "task_abc123",
    "title": "Promote r/gaming discussion",
    "type": "post",
    "description": "Write a genuine post about...",
    "instructions": "Do not mention the brand directly...",
    "subreddit": "gaming",
    "pay": 150,
    "slots": 1,
    "deadline": "2024-12-31T23:59:00Z",
    "requirements": "Account must be 1+ year old",
    "example_post": "Optional example content..."
  },
  "target_guilds": ["guild_id_1", "guild_id_2"]
}
```

> `target_guilds` is optional. Omit to broadcast to all configured guilds.

### API Endpoints Required from Redwire

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/operator/validate` | Validate operator API key |
| `GET` | `/tasks/:id` | Get full task details |
| `POST` | `/tasks/:id/claim` | Submit poster's Reddit link |

**Claim POST body:**
```json
{
  "discord_user_id": "123456789012345678",
  "discord_username": "poster#1234",
  "post_link": "https://reddit.com/r/gaming/comments/abc123/..."
}
```

---

## Sylvia Integration

Sylvia verifies Reddit account quality on every claim.

### Configuration
```env
SYLVIA_API_BASE=https://your-sylvia-instance/v1
SYLVIA_API_KEY=your_key_here
```

### Expected Endpoint
**GET** `/reddit/user/:username`

```json
{
  "username": "redditor123",
  "created_utc": 1609459200,
  "post_karma": 450,
  "comment_karma": 230
}
```

> Field names are flexible — update the mapping in `src/sylvia.js` if Svet's API uses different names.

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DISCORD_TOKEN` | ✅ | Discord bot token |
| `REDWIRE_API_BASE` | ✅ | Redwire API base URL |
| `SYLVIA_API_BASE` | ✅ | Sylvia API base URL |
| `SYLVIA_API_KEY` | ⚠️ | Sylvia auth key (if needed) |
| `WEBHOOK_SECRET` | ⚠️ | Shared HMAC secret with Redwire |
| `PORT` | ❌ | Webhook server port (default: 3000) |

---

## File Structure

```
redwire-bot/
├── index.js              # Entry point
├── .env.example
├── README.md
├── src/
│   ├── commands.js       # /setup /setchannel /status /register
│   ├── interactions.js   # Button + modal handlers (full claim flow)
│   ├── embeds.js         # Embed + modal builders
│   ├── webhook.js        # Express webhook server
│   ├── redwireApi.js     # Redwire API client
│   ├── sylvia.js         # Sylvia Reddit verification client
│   └── db.js             # SQLite database
└── data/
    └── redwire.db        # Auto-created on first run
```

---

## Database Schema

### `guilds` — operator server configs
| Column | Description |
|--------|-------------|
| `guild_id` PK | Discord server ID |
| `api_key` | Redwire operator API key |
| `channel_id` | Tasks channel |

### `posters` — registered poster accounts
| Column | Description |
|--------|-------------|
| `discord_user_id` PK | Discord user ID |
| `guild_id` | Guild registered in |
| `reddit_username` | Linked Reddit account |

### `posted_tasks` — broadcast task tracking
| Column | Description |
|--------|-------------|
| `task_id` | Redwire task ID |
| `guild_id` | Guild posted in |
| `message_id` | Discord message ID (for deletion) |
| `locked` | 1 = claimed, 0 = available |

### `claims` — submission log
| Column | Description |
|--------|-------------|
| `task_id` | Redwire task ID |
| `discord_user_id` | Poster Discord ID |
| `reddit_username` | Poster Reddit account |
| `post_link` | Submitted Reddit URL |
| `status` | pending / verified / failed |

---

## Deployment

```bash
npm install -g pm2
pm2 start index.js --name redwire-bot
pm2 save && pm2 startup
```

Run behind HTTPS (nginx/Caddy). Give Redwire your webhook URL: `https://yourdomain.com/webhook/task`
