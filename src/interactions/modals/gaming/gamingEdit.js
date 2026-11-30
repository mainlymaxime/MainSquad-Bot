
import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits
} from 'discord.js';

import {
  GAMING_CHANNEL_ID,
  GAMING_COLOR,
  GAMING_TIMEZONE,
  gamingPool,
  getGamingEvent,
  getGamingMembers
} from '../../../services/gaming/gamingService.js';

import {
  buildGamingMessage
} from '../../../services/gaming/gamingEmbed.js';

// ========================================
// DATE AND TIME VALIDATION
// ========================================

function parseDate(dateInput, timeInput) {
  const date = dateInput.trim().match(
    /^(\d{1,2})-(\d{1,2})-(\d{4})$/
  );

  const time = timeInput.trim().match(
    /^([01]?\d|2[0-3]):([0-5]\d)$/
  );

  if (!date) {
    throw new Error(
      'Gebruik een datum in DD-MM-JJJJ formaat.'
    );
  }

  if (!time) {
    throw new Error(
      'Gebruik een geldige tijd, bijvoorbeeld 20:00.'
    );
  }

  const day = Number(date[1]);
  const month = Number(date[2]);
  const year = Number(date[3]);

  const hour = Number(time[1]);
  const minute = Number(time[2]);

  const target = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute
  );

  const formatter = new Intl.DateTimeFormat(
    'en-GB',
    {
      timeZone: GAMING_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }
  );

  const matches = [];

  for (const offset of [60, 120]) {
    const candidate = new Date(
      target - offset * 60000
    );

    const parts = Object.fromEntries(
      formatter.formatToParts(candidate)
        .map(p => [p.type, p.value])
    );

    if (
      Number(parts.year) === year &&
      Number(parts.month) === month &&
      Number(parts.day) === day &&
      Number(parts.hour) === hour &&
      Number(parts.minute) === minute
    ) {
      matches.push(candidate);
    }
  }

  if (!matches.length) {
    throw new Error(
      'Deze datum of tijd is ongeldig.'
    );
  }

  if (matches.length > 1) {
    throw new Error(
      'Deze tijd valt tijdens de wintertijdwisseling. Kies een andere tijd.'
    );
  }

  if (matches[0].getTime() <= Date.now()) {
    throw new Error(
      'Je kunt geen activiteit in het verleden plannen.'
    );
  }

  return matches[0];
}

// ========================================
// TWITCH LINK VALIDATION
// ========================================

function parseTwitch(input) {
  let value = input.trim();

  if (!value) return null;

  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error(
      'Vul een geldige Twitch-link in.'
    );
  }

  if (
    !['https:', 'http:'].includes(url.protocol) ||
    !['twitch.tv', 'www.twitch.tv'].includes(url.hostname) ||
    url.username ||
    url.password ||
    !/^\/[a-zA-Z0-9_]+\/?$/.test(url.pathname)
  ) {
    throw new Error(
      'Gebruik een geldige Twitch-kanaallink.'
    );
  }

  return `https://www.twitch.tv${url.pathname}`;
}

// ========================================
// MODAL HANDLER
// ========================================

export default {
  name: 'gaming_edit',

  async execute(interaction, client, args = []) {
    await interaction.deferReply({
      flags: MessageFlags.Ephemeral
    });

    const reply = content =>
      interaction.editReply({
        content,
        allowedMentions: { parse: [] }
      });

    try {
      if (
        !interaction.guild ||
        interaction.channelId !== GAMING_CHANNEL_ID
      ) {
        return reply(
          'Gebruik dit formulier in Mainly Gaming.'
        );
      }

      const eventId = args[0];

      if (!eventId || !/^\d+$/.test(eventId)) {
        return reply('Ongeldige activiteit.');
      }

      const event = await getGamingEvent(eventId);

      if (
        !event ||
        event.guild_id !== interaction.guildId ||
        event.channel_id !== interaction.channelId
      ) {
        return reply(
          'Deze activiteit bestaat niet meer.'
        );
      }

      const isHost =
        event.host_id === interaction.user.id;

      const isModerator =
        interaction.memberPermissions?.has(
          PermissionFlagsBits.ManageMessages
        );

      if (!isHost && !isModerator) {
        return reply(
          'Je mag deze activiteit niet aanpassen.'
        );
      }

      if (
        event.status !== 'active' ||
        new Date(event.scheduled_at).getTime() <= Date.now()
      ) {
        return reply(
          'Deze activiteit kan niet meer worden aangepast.'
        );
      }

      // ========================================
      // READ FORM
      // ========================================

      const game = interaction.fields
        .getTextInputValue('game')
        .trim();

      const dateInput = interaction.fields
        .getTextInputValue('datum');

      const timeInput = interaction.fields
        .getTextInputValue('tijd');

      const description = interaction.fields
        .getTextInputValue('opmerking')
        .trim();

      const streamUrl = parseTwitch(
        interaction.fields.getTextInputValue('twitch')
      );

      if (!game || game.length > 100) {
        return reply(
          'Vul een geldige gamenaam in.'
        );
      }

      if (description.length > 500) {
        return reply(
          'Je opmerking mag maximaal 500 tekens bevatten.'
        );
      }

      const scheduledAt = parseDate(
        dateInput,
        timeInput
      );

      const dateChanged =
        new Date(event.scheduled_at).getTime() !==
        scheduledAt.getTime();

      const gameChanged = event.game !== game;

      // ========================================
      // SAVE CHANGES
      // ========================================

      const pool = await gamingPool();

      const { rows } = await pool.query(`
        UPDATE mainly_gaming_events
        SET game = $2,
            scheduled_at = $3,
            description = $4,
            stream_url = $5,
            reminder_sent = CASE
              WHEN scheduled_at <> $3
              THEN FALSE
              ELSE reminder_sent
            END,
            updated_at = NOW()
        WHERE id = $1
          AND status = 'active'
          AND scheduled_at > NOW()
        RETURNING *
      `, [
        eventId,
        game,
        scheduledAt,
        description || null,
        streamUrl
      ]);

      const updatedEvent = rows[0];

      if (!updatedEvent) {
        return reply(
          'Deze activiteit kan niet meer worden aangepast.'
        );
      }

      const members = await getGamingMembers(
        eventId
      );

      // ========================================
      // UPDATE PUBLIC MESSAGE
      // ========================================

      let refreshed = false;
      let messageUrl = null;

      try {
        const channel = await client.channels.fetch(
          updatedEvent.channel_id
        );

        const message = await channel.messages.fetch(
          updatedEvent.message_id
        );

        await message.edit(
          buildGamingMessage(
            updatedEvent,
            members
          )
        );

        refreshed = true;
        messageUrl = message.url;

      } catch (error) {
        console.error(
          'Mainly Gaming edit message:',
          error
        );
      }

      // ========================================
      // NOTIFY PARTICIPANTS
      // ========================================

      if (dateChanged || gameChanged) {
        const userIds = new Set(
          members.map(m => m.user_id)
        );

        userIds.add(updatedEvent.host_id);
        userIds.delete(interaction.user.id);

        const timestamp = Math.floor(
          scheduledAt.getTime() / 1000
        );

        const embed = new EmbedBuilder()
          .setColor(GAMING_COLOR)
          .setTitle('📅 Activiteit aangepast!')
          .setDescription(
            'Een activiteit waarvoor je bent aangemeld is gewijzigd.'
          )
          .addFields(
            {
              name: '🎮 Game',
              value: game
            },
            {
              name: '📅 Nieuwe planning',
              value: `<t:${timestamp}:F>`
            }
          )
          .setFooter({
            text: 'Mainly Gaming • MainSquad ♡'
          });

        if (messageUrl) {
          embed.addFields({
            name: 'Activiteit',
            value: `[Bekijk activiteit](${messageUrl})`
          });
        }

        for (const userId of userIds) {
          try {
            const user = await client.users.fetch(
              userId
            );

            await user.send({
              embeds: [embed],
              allowedMentions: { parse: [] }
            });

          } catch (error) {
            console.warn(
              'Mainly Gaming edit DM:',
              error.message
            );
          }
        }
      }

      return reply(
        '💗 Je activiteit is succesvol aangepast!' +
        (
          refreshed
            ? ''
            : '\nDe wijzigingen zijn opgeslagen, maar het openbare bericht kon niet worden bijgewerkt.'
        )
      );

    } catch (error) {
      console.error(
        'Mainly Gaming edit:',
        error
      );

      return reply(
        error.message || 'Er ging iets mis.'
      );
    }
  }
};
