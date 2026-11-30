
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits
} from 'discord.js';

import {
  GAMING_CHANNEL_ID,
  GAMING_COLOR,
  MAIN_ROLE_ID,
  getGamingEvent,
  getGamingMembers,
  updateGamingMembership
} from '../../../services/gaming/gamingService.js';

import {
  buildGamingMessage
} from '../../../services/gaming/gamingEmbed.js';

// Prevent simultaneous message updates.
const eventQueues = new Map();

async function queueEvent(eventId, task) {
  const previous = eventQueues.get(eventId) || Promise.resolve();

  const current = previous
    .catch(() => {})
    .then(task);

  eventQueues.set(eventId, current);

  try {
    return await current;
  } finally {
    if (eventQueues.get(eventId) === current) {
      eventQueues.delete(eventId);
    }
  }
}

export default {
  name: 'gaming_action',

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
          'Gebruik deze knop in Mainly Gaming.'
        );
      }

      const member = await interaction.guild.members.fetch(
        interaction.user.id
      );

      const [action, eventId] = args;

      if (!eventId || !/^\d+$/.test(eventId)) {
        return reply('Ongeldige activiteit.');
      }

      const event = await getGamingEvent(eventId);

      if (
        !event ||
        event.guild_id !== interaction.guildId ||
        event.channel_id !== interaction.channelId ||
        event.message_id !== interaction.message.id
      ) {
        return reply(
          'Deze activiteit bestaat niet meer.'
        );
      }

      const isHost =
        event.host_id === interaction.user.id;

      const isModerator =
        member.permissions.has(
          PermissionFlagsBits.ManageMessages
        );

      if (
        !member.roles.cache.has(MAIN_ROLE_ID) &&
        !(action === 'manage' && (isHost || isModerator))
      ) {
        return reply(
          'Je hebt de Main Squad-rol nodig.'
        );
      }

      // ========================================
      // MANAGEMENT
      // ========================================

      if (action === 'manage') {
        if (!isHost && !isModerator) {
          return reply(
            'Alleen de organisator en moderators kunnen deze activiteit beheren.'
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

        const embed = new EmbedBuilder()
          .setColor(GAMING_COLOR)
          .setTitle('⚙️ Beheer activiteit')
          .setDescription(
            `Wat wil je aanpassen aan **${event.game}**?`
          )
          .setFooter({
            text: 'Mainly Gaming • MainSquad ♡'
          });

        const row = new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId(`gaming_manage:edit:${event.id}`)
              .setLabel('Bewerken')
              .setEmoji('✏️')
              .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
              .setCustomId(`gaming_manage:cancel:${event.id}`)
              .setLabel('Annuleren')
              .setEmoji('❌')
              .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
              .setCustomId(`gaming_manage:complete:${event.id}`)
              .setLabel('Afronden')
              .setEmoji('🏁')
              .setStyle(ButtonStyle.Secondary)
          );

        return interaction.editReply({
          embeds: [embed],
          components: [row],
          allowedMentions: { parse: [] }
        });
      }

      // ========================================
      // MEMBERSHIP ACTIONS
      // ========================================

      if (
        !['join', 'reserve', 'costream', 'leave']
          .includes(action)
      ) {
        return reply('Onbekende actie.');
      }

      const result = await queueEvent(
        eventId,
        async () => {
          const result = await updateGamingMembership(
            eventId,
            interaction.user.id,
            action
          );

          const updatedEvent = await getGamingEvent(
            eventId
          );

          const updatedMembers = await getGamingMembers(
            eventId
          );

          let refreshed = true;

          try {
            await interaction.message.edit(
              buildGamingMessage(
                updatedEvent,
                updatedMembers
              )
            );
          } catch (error) {
            refreshed = false;

            console.error(
              'Mainly Gaming message update:',
              error
            );
          }

          return {
            ...result,
            refreshed
          };
        }
      );

      // ========================================
      // RESERVE PROMOTION NOTIFICATION
      // ========================================

      if (result.promotedUserId) {
        try {
          const promotedUser = await client.users.fetch(
            result.promotedUserId
          );

          const timestamp = Math.floor(
            new Date(event.scheduled_at).getTime() / 1000
          );

          const embed = new EmbedBuilder()
            .setColor(GAMING_COLOR)
            .setTitle('🎮 You’re in!')
            .setDescription(
              `Er is een plekje vrijgekomen voor **${event.game}**!\n\n` +
              'Je bent automatisch van de reservelijst naar de squad verplaatst.'
            )
            .addFields(
              {
                name: '📅 Wanneer?',
                value: `<t:${timestamp}:F>`
              },
              {
                name: '👑 Organisator',
                value: `<@${event.host_id}>`
              },
              {
                name: '🎮 Activiteit',
                value: `[Bekijk activiteit](${interaction.message.url})`
              }
            )
            .setFooter({
              text: 'Mainly Gaming • MainSquad ♡'
            });

          await promotedUser.send({
            embeds: [embed],
            allowedMentions: { parse: [] }
          });

        } catch (error) {
          console.warn(
            'Mainly Gaming reserve DM failed:',
            error.message
          );
        }
      }

      return reply(
        result.message +
        (
          result.refreshed
            ? ''
            : '\nJe aanmelding is opgeslagen, maar het openbare bericht kon niet worden bijgewerkt.'
        )
      );

    } catch (error) {
      console.error(
        'Mainly Gaming action:',
        error
      );

      return reply(
        error.message || 'Er ging iets mis.'
      );
    }
  }
};
