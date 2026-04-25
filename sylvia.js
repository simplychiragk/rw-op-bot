const fetch = require('node-fetch');

// ─────────────────────────────────────────────────────────────────────────────
// SYLVIA API CLIENT
// Replace the placeholder URLs below with real endpoints from Svet's docs.
// All functions return a consistent shape so the rest of the bot doesn't care.
// ─────────────────────────────────────────────────────────────────────────────

const SYLVIA_BASE = process.env.SYLVIA_API_BASE || 'https://sylvia.api/v1'; // ← replace
const SYLVIA_KEY  = process.env.SYLVIA_API_KEY  || '';                       // ← replace if needed

const MIN_ACCOUNT_AGE_DAYS  = 30;
const MIN_POST_KARMA        = 100;
const MIN_COMMENT_KARMA     = 100;

function headers() {
  return {
    'Content-Type': 'application/json',
    ...(SYLVIA_KEY ? { 'Authorization': `Bearer ${SYLVIA_KEY}` } : {})
  };
}

/**
 * Fetch a Reddit account's stats via Sylvia.
 *
 * TODO: Replace endpoint + response mapping once you have Svet's docs.
 *
 * Expected Sylvia response shape (adjust field names as needed):
 * {
 *   username: string,
 *   created_utc: number,   // Unix timestamp of account creation
 *   post_karma: number,
 *   comment_karma: number,
 *   exists: boolean
 * }
 */
async function getRedditAccountStats(redditUsername) {
  // ── PLACEHOLDER ── swap this URL + response mapping with real Sylvia endpoint
  const res = await fetch(`${SYLVIA_BASE}/reddit/user/${encodeURIComponent(redditUsername)}`, {
    headers: headers()
  });

  if (res.status === 404) return null; // account doesn't exist
  if (!res.ok) throw new Error(`Sylvia error ${res.status}: ${await res.text()}`);

  const data = await res.json();

  // Normalize to a consistent internal shape regardless of Sylvia's field names
  return {
    username:      data.username      ?? redditUsername,
    createdUtc:    data.created_utc   ?? data.createdUtc   ?? 0,
    postKarma:     data.post_karma    ?? data.postKarma    ?? 0,
    commentKarma:  data.comment_karma ?? data.commentKarma ?? 0,
  };
}

/**
 * Verify a Reddit username meets Bluewire's minimum requirements.
 *
 * Returns:
 * {
 *   ok: boolean,
 *   reason?: string   // human-readable failure reason if ok === false
 * }
 */
async function verifyRedditAccount(redditUsername) {
  let stats;
  try {
    stats = await getRedditAccountStats(redditUsername);
  } catch (err) {
    return { ok: false, reason: `Could not reach Sylvia: ${err.message}` };
  }

  if (!stats) {
    return { ok: false, reason: `Reddit account u/${redditUsername} does not exist.` };
  }

  const ageMs      = Date.now() - stats.createdUtc * 1000;
  const ageDays    = Math.floor(ageMs / (1000 * 60 * 60 * 24));

  const failures = [];

  if (ageDays < MIN_ACCOUNT_AGE_DAYS) {
    failures.push(`Account too new (${ageDays} days old, need ${MIN_ACCOUNT_AGE_DAYS}+)`);
  }
  if (stats.postKarma < MIN_POST_KARMA) {
    failures.push(`Post karma too low (${stats.postKarma}, need ${MIN_POST_KARMA}+)`);
  }
  if (stats.commentKarma < MIN_COMMENT_KARMA) {
    failures.push(`Comment karma too low (${stats.commentKarma}, need ${MIN_COMMENT_KARMA}+)`);
  }

  if (failures.length) {
    return { ok: false, reason: failures.join('\n') };
  }

  return { ok: true };
}

module.exports = { verifyRedditAccount };
