import { MessageFlags } from 'discord.js';
import { PET_CHANNEL_ID, MAIN_ROLE_ID, petWeek } from '../../../services/pets/petService.js';

export default {
  name: 'pet_submit',
  async execute(interaction, client, args = []) {
    const deny = content => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    if (!interaction.guild || interaction.channelId !== PET_CHANNEL_ID) return deny('Gebruik deze knop in Mainly Pets.');
    const member = await interaction.guild.members.fetch(interaction.user.id);
    if (!member.roles.cache.has(MAIN_ROLE_ID)) return deny('Je hebt de Main Squad-rol nodig.');
    const { week, phase } = petWeek();
    if (phase !== 'submit' || args[0] !== week) return deny('Deze aanmeldronde is gesloten.');
    await interaction.showModal({
      custom_id: `pet_submit_modal:${week}`,
      title: 'Mainly Pet of the Week',
      components: [
        { type: 18, label: 'Naam van jouw huisdier', component: { type: 4, custom_id: 'pet_name', style: 1, required: true, max_length: 60, placeholder: 'Hoe heet jouw lieveling?' } },
        { type: 18, label: 'Foto van jouw huisdier', description: 'PNG, JPG, WEBP of GIF, maximaal 8 MB.', component: { type: 19, custom_id: 'pet_photo', min_values: 1, max_values: 1, required: true } }
      ]
    });
  }
};
