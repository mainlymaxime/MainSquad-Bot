
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} from 'discord.js';

import {
  GAMING_COLOR,
  LIVE_HANGOUT_ID
} from './gamingService.js';

export function buildGamingMessage(event, members = []) {
  const players = members.filter(
    m => m.member_type === 'player'
  );

  const reserves = members.filter(
    m => m.member_type === 'reserve'
  );

  const costreamers = members.filter(
    m => m.member_type === 'costream'
  );

  const timestamp = Math.floor(
    new Date(event.scheduled_at).getTime() / 1000
  );

  const closed =
    event.status !== 'active' ||
    new Date(event.scheduled_at).getTime() <= Date.now();

  const embed = new EmbedBuilder()
    .setColor(GAMING_COLOR)
    .setTitle(
      event.is_streaming
        ? '🔴 Going live!'
        : event.allow_costream && !event.looking_for_players
          ? '🎥 Let’s co-stream!'
          : '🎮 Who’s joining?'
    )
    .setDescription(
      event.is_streaming
        ? `<@${event.host_id}> gaat livestreamen!`
        : event.allow_costream && !event.looking_for_players
          ? `<@${event.host_id}> zoekt iemand om samen te streamen!`
          : `<@${event.host_id}> wil samen gamen!`
    )
    .addFields(
      {
        name: '🎮 Game',
        value: event.game,
        inline: true
      },
      {
        name: '👑 Host',
        value: `<@${event.host_id}>`,
        inline: true
      },
      {
        name: '📅 Wanneer?',
        value: `<t:${timestamp}:F>\n<t:${timestamp}:R>`
      }
    )
    .setFooter({
      text: 'Mainly Gaming • MainSquad ♡'
    });

  if (event.is_streaming) {
    embed.addFields({
      name: '🎙️ Live Hangout',
      value: `<#${LIVE_HANGOUT_ID}>`
    });
  }

  if (event.stream_url) {
    embed.addFields({
      name: '🔴 Livestream',
      value: `[Bekijk de stream](${event.stream_url})`
    });
  }

  if (event.allow_costream) {
    embed.addFields({
      name: '💗 Available for co-streaming',
      value: 'Open voor duo- & co-streams!'
    });
  }

  if (event.looking_for_players) {
    const squad = [
      `👑 <@${event.host_id}> — Host`,
      ...players.map(m => `🎮 <@${m.user_id}>`)
    ];

    const available = Math.max(
      0,
      event.max_players - players.length
    );

    if (available > 0) {
      squad.push(`➕ ${available} vrije plek(ken)`);
    }

    const chunks = [];
    let chunk = '';

    for (const line of squad) {
      if ((chunk + '\n' + line).length > 1024) {
        chunks.push(chunk);
        chunk = '';
      }

      chunk += (chunk ? '\n' : '') + line;
    }

    if (chunk) chunks.push(chunk);

    chunks.forEach((value, index) => {
      embed.addFields({
        name: index === 0
          ? `👥 Squad — ${players.length + 1}/${event.max_players + 1}`
          : '👥 Squad — vervolg',
        value
      });
    });
  }

  if (event.allow_reserves) {
    embed.addFields({
      name: `🙋 Reserves — ${reserves.length}/${event.max_reserves}`,
      value: reserves.length
        ? reserves.map(m => `<@${m.user_id}>`).join('\n')
        : 'Nog geen reservespelers.'
    });
  }

  if (event.allow_costream) {
    embed.addFields({
      name: `🎥 Co-streamers — ${costreamers.length}/${event.max_costreamers}`,
      value: costreamers.length
        ? costreamers.map(m => `<@${m.user_id}>`).join('\n')
        : 'Nog geen co-streamers.'
    });
  }

  if (event.description) {
    embed.addFields({
      name: '💬 Extra informatie',
      value: event.description
    });
  }

  const statuses = {
    active: closed
      ? '🔒 Aanmeldingen gesloten'
      : '🟢 Open voor aanmeldingen',
    started: '🎮 Activiteit begonnen',
    cancelled: '❌ Geannuleerd',
    completed: '🏁 Afgelopen'
  };

  embed.addFields({
    name: 'Status',
    value: statuses[event.status] || 'Onbekend'
  });

  if (
    event.status === 'cancelled' ||
    event.status === 'completed'
  ) {
    embed.setColor(0x747474);
  }

  const buttons = [];

  if (event.looking_for_players) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`gaming_action:join:${event.id}`)
        .setLabel(
          players.length >= event.max_players
            ? 'Squad vol'
            : 'Ik doe mee'
        )
        .setEmoji('🎮')
        .setStyle(ButtonStyle.Success)
        .setDisabled(
          closed || players.length >= event.max_players
        )
    );
  }

  if (event.allow_reserves) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`gaming_action:reserve:${event.id}`)
        .setLabel(
          reserves.length >= event.max_reserves
            ? 'Reserves vol'
            : 'Reserve'
        )
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(
          closed || reserves.length >= event.max_reserves
        )
    );
  }

  if (event.allow_costream) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`gaming_action:costream:${event.id}`)
        .setLabel(
          costreamers.length >= event.max_costreamers
            ? 'Co-stream vol'
            : 'Co-streamen'
        )
        .setEmoji('🎥')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(
          closed ||
          costreamers.length >= event.max_costreamers
        )
    );
  }

  if (
    event.looking_for_players ||
    event.allow_costream ||
    event.allow_reserves
  ) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`gaming_action:leave:${event.id}`)
        .setLabel('Afmelden')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(closed)
    );
  }

  const management = [
    new ButtonBuilder()
      .setCustomId(`gaming_action:manage:${event.id}`)
      .setLabel('Beheer activiteit')
      .setEmoji('⚙️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(
        event.status === 'cancelled' ||
        event.status === 'completed'
      )
  ];

  if (event.is_streaming) {
    management.push(
      new ButtonBuilder()
        .setLabel('Live Hangout')
        .setEmoji('🔊')
        .setStyle(ButtonStyle.Link)
        .setURL(
          `https://discord.com/channels/${event.guild_id}/${LIVE_HANGOUT_ID}`
        )
    );
  }

  const components = [];

  if (buttons.length) {
    components.push(
      new ActionRowBuilder().addComponents(buttons)
    );
  }

  components.push(
    new ActionRowBuilder().addComponents(management)
  );

  return {
    embeds: [embed],
    components,
    allowedMentions: { parse: [] }
  };
}
