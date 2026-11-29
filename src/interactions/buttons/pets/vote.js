import { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import { PET_CHANNEL_ID, MAIN_ROLE_ID, petWeek, listPets, votePet } from '../../../services/pets/petService.js';

export default {
  name: 'pet_vote',
  async execute(interaction, client, args = []) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const reply = content => interaction.editReply({ content, allowedMentions: { parse: [] } });
    try {
      if (!interaction.guild || interaction.channelId !== PET_CHANNEL_ID) return reply('Gebruik deze knop in Mainly Pets.');
      const member = await interaction.guild.members.fetch(interaction.user.id);
      if (!member.roles.cache.has(MAIN_ROLE_ID)) return reply('Je hebt de Main Squad-rol nodig.');
      const { week, phase } = petWeek();
      if (phase !== 'vote' || args[0] !== week) return reply('Deze stemming is gesloten of nog niet geopend.');
      if (args[1] === 'cast') {
        await votePet(interaction.guildId, interaction.user.id, week, args[2]);
        return reply('💗 Je stem is opgeslagen! Bedankt voor het stemmen.');
      }
      const entries = (await listPets(interaction.guildId, week)).filter(e => e.owner_id !== interaction.user.id);
      if (!entries.length) return reply('Er zijn geen andere huisdieren waarop je kunt stemmen.');
      const requested = Number(args[2] ?? 0);
      const index = Math.max(0, Math.min(entries.length - 1, Number.isSafeInteger(requested) ? requested : 0));
      const entry = entries[index];
      const file = new AttachmentBuilder(entry.photo, { name: 'huisdier.jpg' });
      const embed = new EmbedBuilder().setColor('#c27080').setTitle(entry.pet_name).setImage('attachment://huisdier.jpg').setDescription('Kies jouw favoriete huisdiertje! Je kunt maar één keer stemmen.').setFooter({ text: `Deelnemer ${index + 1} van ${entries.length}` });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`pet_vote:${week}:page:${index-1}`).setLabel('Vorige').setStyle(ButtonStyle.Secondary).setDisabled(index === 0),
        new ButtonBuilder().setCustomId(`pet_vote:${week}:cast:${entry.id}`).setLabel('Stem op dit huisdier').setEmoji('🐾').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`pet_vote:${week}:page:${index+1}`).setLabel('Volgende').setStyle(ButtonStyle.Secondary).setDisabled(index === entries.length-1)
      );
      return interaction.editReply({ embeds: [embed], files: [file], components: [row], allowedMentions: { parse: [] } });
    } catch (error) {
      console.error('Mainly Pets vote:', error);
      return reply(error.message || 'Er ging iets mis.');
    }
  }
};

