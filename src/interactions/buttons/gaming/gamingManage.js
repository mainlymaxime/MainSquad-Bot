
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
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

export default {
  name: 'gaming_manage',

  async execute(interaction, client, args = []) {
    const [action, eventId] = args;

    const reply = async content => {
      const payload = {
        content,
        allowedMentions: { parse: [] }
      };

      if (interaction.deferred || interaction.replied) {
        return interaction.editReply(payload);
      }

      return interaction.reply({
        ...payload,
        flags: MessageFlags.Ephemeral
      });
    };

    try {
      if (
        !interaction.guild ||
        interaction.channelId !== GAMING_CHANNEL_ID
      ) {
        return reply(
          'Gebruik deze knop in Mainly Gaming.'
        );
      }

      if (!eventId || !/^\d+$/.test(eventId)) {
        return reply('Ongeldige activiteit.');
      }

      if (action !== 'edit') {
        await interaction.deferReply({
          flags: MessageFlags.Ephemeral
        });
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
          'Je mag deze activiteit niet beheren.'
        );
      }

      if (
        event.status === 'cancelled' ||
        event.status === 'completed'
      ) {
        return reply(
          'Deze activiteit is al afgesloten.'
        );
      }

      // ========================================
      // EDIT EVENT
      // ========================================

      if (action === 'edit') {
        if (
          event.status !== 'active' ||
          new Date(event.scheduled_at).getTime() <= Date.now()
        ) {
          return reply(
            'Een begonnen activiteit kan niet meer worden aangepast.'
          );
        }

        const scheduled = new Date(
          event.scheduled_at
        );

        const date = new Intl.DateTimeFormat(
          'nl-NL',
          {
            timeZone: GAMING_TIMEZONE,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
          }
        ).format(scheduled);

        const time = new Intl.DateTimeFormat(
          'nl-NL',
          {
            timeZone: GAMING_TIMEZONE,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
          }
        ).format(scheduled);

        const modal = new ModalBuilder()
          .setCustomId(`gaming_edit:${event.id}`)
          .setTitle('Activiteit aanpassen');

        const gameInput = new TextInputBuilder()
          .setCustomId('game')
          .setLabel('Game')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100)
          .setValue(event.game);

        const dateInput = new TextInputBuilder()
          .setCustomId('datum')
          .setLabel('Datum (DD-MM-JJJJ)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue(date);

        const timeInput = new TextInputBuilder()
          .setCustomId('tijd')
          .setLabel('Tijd (HH:MM)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue(time);

        const descriptionInput =
          new TextInputBuilder()
            .setCustomId('opmerking')
            .setLabel('Extra informatie')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(false)
            .setMaxLength(500);

        if (event.description) {
          descriptionInput.setValue(
            event.description
          );
        }

        const streamInput = new TextInputBuilder()
          .setCustomId('twitch')
          .setLabel('Twitch-link')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(200);

        if (event.stream_url) {
          streamInput.setValue(
            event.stream_url
          );
        }

        modal.addComponents(
          new ActionRowBuilder()
            .addComponents(gameInput),

          new ActionRowBuilder()
            .addComponents(dateInput),

          new ActionRowBuilder()
            .addComponents(timeInput),

          new ActionRowBuilder()
            .addComponents(descriptionInput),

          new ActionRowBuilder()
            .addComponents(streamInput)
        );

        return interaction.showModal(modal);
      }

      // ========================================
      // CANCEL CONFIRMATION
      // ========================================

      if (action === 'cancel') {
        const embed = new EmbedBuilder()
          .setColor(GAMING_COLOR)
          .setTitle('Activiteit annuleren?')
          .setDescription(
            `Weet je zeker dat je **${event.game}** wilt annuleren?\n\n` +
            'Alle aanmeldingen worden gesloten en deelnemers ontvangen een bericht.'
          );

        const row = new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId(
                `gaming_manage:confirm_cancel:${event.id}`
              )
              .setLabel('Ja, annuleren')
              .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
              .setCustomId(
                `gaming_manage:back:${event.id}`
              )
              .setLabel('Terug')
              .setStyle(ButtonStyle.Secondary)
          );

        return interaction.editReply({
          embeds: [embed],
          components: [row],
          allowedMentions: { parse: [] }
        });
      }

      // ========================================
      // CLOSE CONFIRMATION MENU
      // ========================================

      if (action === 'back') {
        return interaction.editReply({
          content: 'Je activiteit blijft ongewijzigd.',
          embeds: [],
          components: []
        });
      }

      // ========================================
      // CANCEL OR COMPLETE EVENT
      // ========================================

      if (
        action === 'confirm_cancel' ||
        action === 'complete'
      ) {
        const pool = await gamingPool();

        const newStatus =
          action === 'confirm_cancel'
            ? 'cancelled'
            : 'completed';

        const { rows } = await pool.query(`
          UPDATE mainly_gaming_events
          SET status = $2,
              updated_at = NOW()
          WHERE id = $1
            AND status IN ('active', 'started')
          RETURNING *
        `, [eventId, newStatus]);

        const updatedEvent = rows[0];

        if (!updatedEvent) {
          return reply(
            'Deze activiteit is al afgesloten.'
          );
        }

        const members = await getGamingMembers(
          eventId
        );

        // Update the original public message.

        let refreshed = false;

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

        } catch (error) {
          console.error(
            'Mainly Gaming message update:',
            error
          );
        }

        // Notify participants when cancelled.

        if (newStatus === 'cancelled') {
          const userIds = new Set(
            members.map(m => m.user_id)
          );

          userIds.add(updatedEvent.host_id);
          userIds.delete(interaction.user.id);

          const timestamp = Math.floor(
            new Date(
              updatedEvent.scheduled_at
            ).getTime() / 1000
          );

          const notification = new EmbedBuilder()
            .setColor(GAMING_COLOR)
            .setTitle('❌ Activiteit geannuleerd')
            .setDescription(
              `De geplande activiteit **${updatedEvent.game}** is helaas geannuleerd.`
            )
            .addFields({
              name: 'Oorspronkelijke datum',
              value: `<t:${timestamp}:F>`
            })
            .setFooter({
              text: 'Mainly Gaming • MainSquad ♡'
            });

          for (const userId of userIds) {
            try {
              const user = await client.users.fetch(
                userId
              );

              await user.send({
                embeds: [notification],
                allowedMentions: { parse: [] }
              });

            } catch (error) {
              console.warn(
                'Mainly Gaming cancellation DM:',
                error.message
              );
            }
          }
        }

        const successMessage =
          newStatus === 'cancelled'
            ? '❌ De activiteit is geannuleerd.'
            : '🏁 De activiteit is afgerond.';

        return interaction.editReply({
          content: successMessage + (
            refreshed
              ? ''
              : '\nDe wijziging is opgeslagen, maar het openbare bericht kon niet worden bijgewerkt.'
          ),
          embeds: [],
          components: [],
          allowedMentions: { parse: [] }
        });
      }

      return reply('Onbekende beheeractie.');

    } catch (error) {
      console.error(
        'Mainly Gaming management:',
        error
      );

      return reply(
        error.message || 'Er ging iets mis.'
      );
    }
  }
};
