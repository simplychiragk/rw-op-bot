const fetch = require('node-fetch');

const REDWIRE_BASE = process.env.REDWIRE_API_BASE || 'https://redwire.work/api';

/**
 * Validate an operator API key with Redwire
 */
async function validateApiKey(apiKey) {
  try {
    const res = await fetch(`${REDWIRE_BASE}/operator/validate`, {
      headers: { 'Authorization': `Bearer ${apiKey}` }
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Fetch full task details by task ID
 */
async function getTaskDetails(taskId, apiKey) {
  const res = await fetch(`${REDWIRE_BASE}/tasks/${taskId}`, {
    headers: { 'Authorization': `Bearer ${apiKey}` }
  });
  if (!res.ok) throw new Error(`Failed to fetch task: ${res.status}`);
  return res.json();
}

/**
 * Submit a claim (poster Discord ID + post link) to Redwire for verification
 */
async function submitClaim(taskId, apiKey, discordUserId, discordUsername, postLink) {
  const res = await fetch(`${REDWIRE_BASE}/tasks/${taskId}/claim`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      discord_user_id: discordUserId,
      discord_username: discordUsername,
      post_link: postLink
    })
  });

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

module.exports = { validateApiKey, getTaskDetails, submitClaim };
