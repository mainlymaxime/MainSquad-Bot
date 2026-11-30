
import {
  SlashCommandBuilder,
  MessageFlags
} from 'discord.js';

import {
  GAMING_CHANNEL_ID,
  GAMING_TIMEZONE,
  MAIN_ROLE_ID,
  createGamingEvent,
  setGamingMessage
} from '../../services/gaming/gamingService.js';

import {
  buildGamingMessage
} from '../../services/gaming/gamingEmbed.js';

function localParts(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: GAMING_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);

  return Object.fromEntries(
    parts.map(p => [p.type, p.value])
  );
}

function parseGamingDate(dateInput, timeInput) {
  const now = localParts(new Date());

  let day = Number(now.day);
  let month = Number(now.month);
  let year = Number(now.year);

  const input = (dateInput || 'vandaag')
    .trim()
    .toLowerCase();

  if (input === 'morgen') {
    const tomorrow = new Date(
      Date.UTC(year, month - 1, day + 1)
    );

    day = tomorrow.getUTCDate();
    month = tomorrow.getUTCMonth() + 1;
    year = tomorrow.getUTCFullYear();

  } else if (input !== 'vandaag') {
    const match = input.match(
      /^(\d{1,2})-(\d{1,2})-(\d{4})$/
    );

    if (!match) {
      throw new Error(
        'Gebruik vandaag, morgen of DD-MM-JJJJ.'
      );
    }

    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  }

  const time = timeInput.trim().match(
    /^([01]?\d|2[0-3]):([0-5]\d)$/
  );

  if (!time) {
    throw new Error(
      'Gebruik een geldige tijd, bijvoorbeeld 20:00.'
    );
  }

  const hour = Number(time[1]);
  const minute = Number(time[2]);

  const target = Date.UTC(
    year, month - 1, day, hour, minute
  );

  const matches = [];

  for (const offset of [60, 120]) {
    const candidate = new Date(
      target - offset * 60000
    );

    const p = localParts(candidate);

    if (
      Number(p.year) === year &&
      Number(p.month) === month &&
      Number(p.day) === day &&
      Number(p.hour) === hour &&
      Number(p.minute) === minute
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

  const scheduledAt = matches[0];

  if (scheduledAt.getTime() <= Date.now()) {
    throw new Error(
      'Je kunt geen activiteit in het verleden plannen.'
    );
  }

  return scheduledAt;
}

export default {
  data: new SlashCommandBuilder()
    .setName('gamen')
    .setDescription(
      'Plan een gaming sessie of livestream met de MainSquad!'
    )

    .addStringOption(o =>
      o.setName('game')
        .setDescription('Welke game ga je spelen?')
        .setRequired(true)
        .setMaxLength(100)
    )

    .addStringOption(o =>
      o.setName('tijd')
        .setDescription('Nederlandse tijd, bijvoorbeeld 20:00')
        .setRequired(true)
    )

    .addStringOption(o =>
      o.setName('datum')
        .setDescription('Vandaag, morgen of DD-MM-JJJJ')
    )

    .addBooleanOption(o =>
      o.setName('livestreamen')
        .setDescription('Ga je livestreamen in de Live Hangout?')
    )

    .addBooleanOption(o =>
      o.setName('spelers_zoeken')
        .setDescription('Zoek je mensen om mee te gamen?')
    )

    .addIntegerOption(o =>
      o.setName('aantal_spelers')
        .setDescription('Hoeveel EXTRA spelers zoek je?')
        .setMinValue(1)
        .setMaxValue(30)
    )

    .addBooleanOption(o =>
      o.setName('reserves')
        .setDescription('Wil je reservespelers toestaan?')
    )

    .addIntegerOption(o =>
      o.setName('aantal_reserves')
        .setDescription('Hoeveel reservespelers?')
        .setMinValue(1)
        .setMaxValue(10)
    )

    .addBooleanOption(o =>
      o.setName('co_stream')
        .setDescription('Available for duo- of co-streaming?')
    )

    .addIntegerOption(o =>
      o.setName('aantal_streamers')
        .setDescription('Hoeveel extra streamers zoek je?')
        .setMinValue(1)
        .setMaxValue(10)
    )

    .addStringOption(o =>
      o.setName('twitch')
        .setDescription('Link naar je Twitch-kanaal')
        .setMaxLength(200)
    )

    .addStringOption(o =>
      o.setName('opmerking')
        .setDescription('Extra informatie over je activiteit')
        .setMaxLength(500)
    ),

  category: 'community',

  async execute(interaction, config, client) {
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
          `Gebruik dit commando in <#${GAMING_CHANNEL_ID}>.`
        );
      }

      const member = await interaction.guild.members.fetch(
        interaction.user.id
      );

      if (!member.roles.cache.has(MAIN_ROLE_ID)) {
        return reply(
          'Je hebt de Main Squad-rol nodig.'
        );
      }

      const options = interaction.options;

      const game = options.getString('game', true);

      const scheduledAt = parseGamingDate(
        options.getString('datum'),
        options.getString('tijd', true)
      );

      const isStreaming =
        options.getBoolean('livestreamen') ?? false;

      const allowCostream =
        options.getBoolean('co_stream') ??
        Boolean(options.getInteger('aantal_streamers'));

      const lookingForPlayers =
        options.getBoolean('spelers_zoeken') ??
        (
          Boolean(options.getInteger('aantal_spelers')) ||
          (!isStreaming && !allowCostream)
        );

      const allowReserves =
        options.getBoolean('reserves') ??
        Boolean(options.getInteger('aantal_reserves'));

      if (allowReserves && !lookingForPlayers) {
        return reply(
          'Je kunt alleen reserves toevoegen als je spelers zoekt.'
        );
      }

      if (
        !isStreaming &&
        !lookingForPlayers &&
        !allowCostream
      ) {
        return reply(
          'Kies minimaal één activiteit.'
        );
      }

      const maxPlayers = lookingForPlayers
        ? options.getInteger('aantal_spelers') ?? 3
        : 0;

      const maxReserves = allowReserves
        ? options.getInteger('aantal_reserves') ?? 2
        : 0;

      const maxCostreamers = allowCostream
        ? options.getInteger('aantal_streamers') ?? 1
        : 0;

      let streamUrl = options.getString('twitch');

      if (streamUrl) {
        streamUrl = streamUrl.trim();

        if (!/^https?:\/\//i.test(streamUrl)) {
          streamUrl = `https://${streamUrl}`;
        }

        let url;

        try {
          url = new URL(streamUrl);
        } catch {
          return reply(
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
          return reply(
            'Gebruik een geldige Twitch-kanaallink.'
          );
        }

        streamUrl = `https://www.twitch.tv${url.pathname}`;
      }

      const event = await createGamingEvent({
        guildId: interaction.guildId,
        hostId: interaction.user.id,
        game,
        scheduledAt,
        description: options.getString('opmerking'),
        streamUrl,
        isStreaming,
        lookingForPlayers,
        maxPlayers,
        allowReserves,
        maxReserves,
        allowCostream,
        maxCostreamers
      });

      const message = await interaction.channel.send(
        buildGamingMessage(event, [])
      );

      await setGamingMessage(event.id, message.id);

      return reply(
        `🎮 Je activiteit is aangemaakt!\n${message.url}`
      );

    } catch (error) {
      console.error('Mainly Gaming command:', error);

      return reply(
        '🎮 ' + (error.message || 'Er ging iets mis.')
      );
    }
  }
};
