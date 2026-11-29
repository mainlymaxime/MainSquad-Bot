import { MessageFlags, PermissionFlagsBits } from 'discord.js';
const ROLE = '1225514969270059061';
export default {
  name: 'welcome_accept_rules',
  async execute(interaction, client, args = []) {
    const [owner, mode] = args;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const reply = content => interaction.editReply({ content });
    if (!interaction.guild || owner !== interaction.user.id) return reply('Dit is niet jouw welkomstbericht.');
    if (mode === 'test') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return reply('Geen toegang.');
      const role = await interaction.guild.roles.fetch(ROLE);
      return reply(role?.editable ? '🧪 Test geslaagd! De rol is beschikbaar en toekenbaar. Er is niets gewijzigd.' : '⚠️ Test: de rol ontbreekt of de bot kan deze niet toekennen.');
    }
    if (mode) return reply('Ongeldige knop.');
    const role = await interaction.guild.roles.fetch(ROLE);
    if (!role?.editable) return reply('De bot kan de Main Squad-rol niet toekennen. Waarschuw een admin.');
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const key = `guild:${interaction.guildId}:rulesAccepted:${member.id}`;
    if (!member.roles.cache.has(ROLE) || !(await client.db.get(key))) {
      await client.db.set(key, { acceptedAt: new Date().toISOString(), age18Declared: true });
      await member.roles.add(role, 'Serverregels en 18+ verklaring geaccepteerd');
    }
    return reply('💗 Je hebt de regels geaccepteerd! Je hebt nu toegang tot de volledige MainSquad. Veel plezier topper!');
  },
};
