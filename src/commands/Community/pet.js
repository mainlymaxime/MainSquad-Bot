import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { PET_CHANNEL_ID, MAIN_ROLE_ID, petPool, petWeek, submitPet, listPets } from '../../services/pets/petService.js';

export default {
  data: new SlashCommandBuilder().setName('pet').setDescription('Mainly Pet of the Week')
    .addSubcommand(s => s.setName('submit').setDescription('Meld je huisdier aan').addStringOption(o => o.setName('naam').setDescription('Naam van je huisdier').setRequired(true).setMaxLength(60)).addAttachmentOption(o => o.setName('foto').setDescription('Foto van je huisdier').setRequired(true)))
    .addSubcommand(s => s.setName('vote').setDescription('Bekijk de deelnemers en stem'))
    .addSubcommand(s => s.setName('winner').setDescription('Bekijk de laatste winnaar'))
    .addSubcommand(s => s.setName('halloffame').setDescription('Bekijk eerdere winnaars'))
    .addSubcommand(s => s.setName('stats').setDescription('Bekijk jouw wedstrijdstatistieken')),
  category: 'community',
  async execute(interaction, config, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const reply = content => interaction.editReply({content, allowedMentions:{parse:[]}});
    try {
      if (!interaction.guild || interaction.channelId !== PET_CHANNEL_ID) return reply(`Gebruik dit commando in <#${PET_CHANNEL_ID}>.`);
      const member = await interaction.guild.members.fetch(interaction.user.id);
      if (!member.roles.cache.has(MAIN_ROLE_ID)) return reply('Je hebt de Main Squad-rol nodig.');
      const guild = interaction.guildId, user = interaction.user.id, action = interaction.options.getSubcommand();
      if (action === 'submit') {
        await submitPet(guild,user,interaction.options.getString('naam',true),interaction.options.getAttachment('foto',true));
        return reply('🐾 Je huisdiertje is aangemeld! Zondag om 09:00 opent de stemming als er meerdere deelnemers zijn.');
      }
      if (action === 'vote') {
        const {week,phase} = petWeek();
        if (phase !== 'vote') return reply('Stemmen kan zondag van 09:00 tot 20:00.');
        const entries = await listPets(guild,week);
        if (!entries.length) return reply('Er zijn geen deelnemers.');
        if (entries.length===1) return reply('Er is één deelnemer. Deze wint automatisch om 20:00.');
        return interaction.editReply({content:'🐾 Bekijk de deelnemers via het stembericht in dit kanaal.',allowedMentions:{parse:[]}});
      }
      const pool = await petPool();
      if (action === 'stats') {
        const {rows:[r]} = await pool.query(`SELECT (SELECT count(*) FROM mainly_pet_entries WHERE guild_id=$1 AND owner_id=$2) AS entries, (SELECT count(*) FROM mainly_pet_votes WHERE guild_id=$1 AND voter_id=$2) AS voted, (SELECT count(*) FROM mainly_pet_results r JOIN mainly_pet_entries e ON e.id=r.entry_id WHERE r.guild_id=$1 AND e.owner_id=$2) AS wins`,[guild,user]);
        return reply(`🐾 **Jouw statistieken**\nInzendingen: ${r.entries}\nUitgebrachte stemmen: ${r.voted}\nGewonnen rondes: ${r.wins}`);
      }
      const {rows} = await pool.query(`SELECT to_char(r.week,'DD-MM-YYYY') AS week,e.pet_name,e.owner_id,r.votes FROM mainly_pet_results r JOIN mainly_pet_entries e ON e.id=r.entry_id WHERE r.guild_id=$1 ORDER BY r.week DESC LIMIT $2`,[guild,action==='winner'?1:10]);
      return reply(rows.length ? '🏆 **'+(action==='winner'?'Laatste winnaar':'Hall of Fame')+'**\n'+rows.map(r=>`${r.week} — ${r.pet_name} (<@${r.owner_id}>)${Number(r.votes)>0 ? ` · ${r.votes} ${Number(r.votes)===1 ? 'stem' : 'stemmen'}` : ''}`).join('\n') : 'Er zijn nog geen winnaars.');
    } catch (error) {
      console.error('Mainly Pets command:',error);
      return reply('🐾 '+(error.message || 'Er ging iets mis.'));
    }
  }
};
