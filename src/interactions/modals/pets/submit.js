import { MessageFlags } from 'discord.js';
import { PET_CHANNEL_ID, MAIN_ROLE_ID, petWeek, submitPet } from '../../../services/pets/petService.js';

export default {
  name: 'pet_submit_modal',
  async execute(interaction, client, args = []) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const reply = content => interaction.editReply({ content, allowedMentions: { parse: [] } });
    try {
      if (!interaction.guild || interaction.channelId !== PET_CHANNEL_ID) return reply('Gebruik dit formulier in Mainly Pets.');
      const member = await interaction.guild.members.fetch(interaction.user.id);
      if (!member.roles.cache.has(MAIN_ROLE_ID)) return reply('Je hebt de Main Squad-rol nodig.');
      const { week, phase } = petWeek();
      if (phase !== 'submit' || args[0] !== week) return reply('Deze aanmeldronde is gesloten.');
      const name = interaction.fields.getTextInputValue('pet_name');
      const files = interaction.fields.getUploadedFiles('pet_photo', true);
      const photo = files.first();
      await submitPet(interaction.guildId, interaction.user.id, name, photo);
      return reply('🐾 Jouw huisdiertje is aangemeld! Zondag om 09:00 opent de stemming. Veel succes! 💗');
    } catch (error) {
      console.error('Mainly Pets submission:', error);
      return reply('🐾 Aanmelden mislukt: ' + (error.message || 'Probeer het later opnieuw.'));
    }
  }
};
