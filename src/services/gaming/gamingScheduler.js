
import { EmbedBuilder } from 'discord.js';

import {
  GAMING_COLOR,
  LIVE_HANGOUT_ID,
  gamingPool,
  getGamingEvent,
  getGamingMembers
} from './gamingService.js';

import {
  buildGamingMessage
} from './gamingEmbed.js';

let schedulerTimer = null;
let running = false;

// ========================================
// REFRESH PUBLIC MESSAGE
// ========================================

async function refreshGamingMessage(client, eventId) {
  try {
    const event = await getGamingEvent(eventId);

    if (!event || !event.message_id) return;

    const members = await getGamingMembers(eventId);

    const channel = await client.channels.fetch(
      event.channel_id
    );

    const message = await channel.messages.fetch(
      event.message_id
    );

    await message.edit(
      buildGamingMessage(event, members)
    );

  } catch (error) {
    console.error(
      'Mainly Gaming scheduler message update:',
      error.message
    );
  }
}

// ========================================
// SEND REMINDERS
// ========================================

async function sendGamingReminder(client, event) {
  const members = await getGamingMembers(event.id);

  const userIds = new Set([
    event.host_id,
    ...members
      .filter(m => m.member_type !== 'reserve')
      .map(m => m.user_id)
  ]);

  const timestamp = Math.floor(
    new Date(event.scheduled_at).getTime() / 1000
  );

  const messageUrl =
    `https://discord.com/channels/${event.guild_id}/${event.channel_id}/${event.message_id}`;

  const embed = new EmbedBuilder()
    .setColor(GAMING_COLOR)
    .setTitle('🎮 Gaming reminder!')
    .setDescription(
      `Het is bijna tijd voor **${event.game}**!\n\n` +
      'Vergeet je geplande activiteit niet. 💗'
    )
    .addFields(
      {
        name: '📅 Wanneer?',
        value: `<t:${timestamp}:F>\n<t:${timestamp}:R>`
      },
      {
        name: '👑 Organisator',
        value: `<@${event.host_id}>`
      },
      {
        name: '🎮 Activiteit',
        value: `[Bekijk activiteit](${messageUrl})`
      }
    )
    .setFooter({
      text: 'Mainly Gaming • MainSquad ♡'
    });

  if (event.is_streaming) {
    embed.addFields({
      name: '🎙️ Live Hangout',
      value: `[Open Live Hangout](https://discord.com/channels/${event.guild_id}/${LIVE_HANGOUT_ID})`
    });
  }

  for (const userId of userIds) {
    try {
      const user = await client.users.fetch(userId);

      await user.send({
        embeds: [embed],
        allowedMentions: { parse: [] }
      });

    } catch (error) {
      console.warn(
        'Mainly Gaming reminder DM:',
        error.message
      );
    }
  }
}

// ========================================
// SCHEDULER TICK
// ========================================

async function gamingTick(client) {
  if (running || !client.isReady()) return;

  running = true;

  try {
    const pool = await gamingPool();

    // Claim reminders that are due.

    const { rows: reminders } = await pool.query(`
      UPDATE mainly_gaming_events
      SET reminder_sent = TRUE,
          updated_at = NOW()
      WHERE status = 'active'
        AND reminder_sent = FALSE
        AND message_id IS NOT NULL
        AND scheduled_at > NOW()
        AND scheduled_at <= NOW() + INTERVAL '30 minutes'
      RETURNING *
    `);

    for (const event of reminders) {
      try {
        await sendGamingReminder(client, event);

      } catch (error) {
        console.error(
          'Mainly Gaming reminder:',
          error
        );
      }
    }

    // Mark activities as started.

    const { rows: started } = await pool.query(`
      UPDATE mainly_gaming_events
      SET status = 'started',
          updated_at = NOW()
      WHERE status = 'active'
        AND scheduled_at <= NOW()
      RETURNING id
    `);

    for (const event of started) {
      await refreshGamingMessage(client, event.id);
    }

    // Automatically complete old activities.

    const { rows: completed } = await pool.query(`
      UPDATE mainly_gaming_events
      SET status = 'completed',
          updated_at = NOW()
      WHERE status = 'started'
        AND scheduled_at <= NOW() - INTERVAL '12 hours'
      RETURNING id
    `);

    for (const event of completed) {
      await refreshGamingMessage(client, event.id);
    }

  } catch (error) {
    console.error(
      'Mainly Gaming scheduler:',
      error
    );

  } finally {
    running = false;
  }
}

// ========================================
// START SCHEDULER
// ========================================

export function startGamingScheduler(client) {
  if (schedulerTimer) return;

  console.log(
    '[Mainly Gaming] Scheduler started.'
  );

  void gamingTick(client);

  schedulerTimer = setInterval(() => {
    void gamingTick(client);
  }, 30_000);

  schedulerTimer.unref?.();
}

// ========================================
// STOP SCHEDULER
// ========================================

export function stopGamingScheduler() {
  if (!schedulerTimer) return;

  clearInterval(schedulerTimer);
  schedulerTimer = null;

  console.log(
    '[Mainly Gaming] Scheduler stopped.'
  );
}
