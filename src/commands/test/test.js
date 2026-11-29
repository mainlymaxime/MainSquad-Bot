import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { getWelcomeConfig } from '../../utils/database.js';
import { sendWelcome } from '../../events/guildMemberAdd.js';
const ADMIN = '1576445659081609346';
const tests = [['status','🟢 Bot status'],['welcome','💗 Welkomstbericht'],['reminder','📢 Reminder'],['birthday','🎂 Verjaardag'],['twitch','💜 Twitch'],['verification','🔐 Verificatie'],['database','💾 Database'],['health','⚙️ System health'],['pet-open','🐾 Pet aanmeldingen'],['pet-vote','🗳️ Pet stemming'],['pet-winner','🏆 Pet winnaar']];
export async function runTest(interaction, client, action) {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return interaction.reply({content:'Geen toegang.',flags:MessageFlags.Ephemeral});
  await interaction.deferReply({flags:MessageFlags.Ephemeral});
  const done = content => interaction.editReply({content});
  try {
    const channel = await interaction.guild.channels.fetch(ADMIN);
    if (!channel?.isTextBased() || !channel.send) return done('Adminchannel niet beschikbaar.');
    const send = content => channel.send({content,allowedMentions:{parse:[]}});
    if (action === 'status') { await client.sendBotStatus(); }
    else if (action === 'welcome' || action === 'verification') {
      const member = await interaction.guild.members.fetch(interaction.user.id);
      await sendWelcome(member, await getWelcomeConfig(client, interaction.guildId), channel, true);
    } else if (action === 'reminder') {
      await channel.send({content:'🧪 TEST — 💗 **Kleine MainSquad reminder!**\n\n🎥 Stream je zelf? Vergeet dan niet je **Twitch te koppelen**! We zijn superbenieuwd naar jullie streams en vinden het leuk om te ontdekken wat jullie zelf spelen & maken. 👀💜\n\n🎂 En voeg meteen even je **verjaardag** toe, zodat we je natuurlijk niet zomaar laten wegkomen zonder een felicitatie. 😂💗\n\nJe regelt het heel makkelijk via de knopjes hieronder. ✨',allowedMentions:{parse:[]},components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('welcome_birthday').setLabel('Verjaardag toevoegen').setEmoji('🎂').setStyle(ButtonStyle.Primary).setDisabled(true),new ButtonBuilder().setCustomId('welcome_twitch').setLabel('Twitch koppelen').setEmoji('💜').setStyle(ButtonStyle.Primary).setDisabled(true))]});
    } else if (action === 'birthday') await send('🧪 VOORBEELD — 🎂 Gefeliciteerd met je verjaardag! 💗');
    else if (action === 'twitch') await send('🧪 VOORBEELD — 💜 Een MainSquad-lid is live op Twitch!');
    else if (action === 'database') { await client.db.get(`guild:${interaction.guildId}:rulesAccepted:${interaction.user.id}`); await send('🧪 Database: leesoperatie geslaagd.'); }
    else if (action === 'health') await send(`🧪 Bot ready: ${client.isReady()} | Commands: ${client.commands.size} | Buttons: ${client.buttons.size} | Ping: ${client.ws.ping} ms`);
    else if (action === 'pet-open' || action === 'pet-vote') {
      const open = action === 'pet-open';
      const preview = new EmbedBuilder().setColor('#c27080')
        .setTitle(open ? '🐾 Mainly Pet of the Week!' : '🗳️ De stembussen zijn geopend!')
        .setDescription(open ? 'Een nieuwe week, een nieuwe kans om jouw huisdiertje in de spotlight te zetten! 💗\n\nStuur jouw favoriete foto in. Aanmelden kan tot zondag 09:00.' : 'Kies jouw favoriete huisdiertje! Je kunt anoniem stemmen tot vanavond 20:00. 🐾')
        .setFooter({text:'🧪 TEST — geen echte wedstrijd'});
      const button = new ButtonBuilder().setCustomId(`preview_${action}`).setLabel(open ? 'Mijn huisdier aanmelden' : 'Breng je stem uit').setEmoji(open ? '📸' : '🐾').setStyle(open ? ButtonStyle.Primary : ButtonStyle.Success).setDisabled(true);
      await channel.send({embeds:[preview],components:[new ActionRowBuilder().addComponents(button)],allowedMentions:{parse:[]}});
    } else if (action === 'pet-winner') {
      const { createPetCard } = await import('../../services/pets/petCard.js');
      const member = await interaction.guild.members.fetch(interaction.user.id);
      const photo = member.displayAvatarURL({extension:'png',size:512,forceStatic:true});
      const card = await createPetCard(member,'Testhuisdier',18,photo);
      const preview = new EmbedBuilder().setColor('#c27080').setTitle('🏆 We hebben een winnaar!').setDescription(`Gefeliciteerd <@${member.id}>! **Testhuisdier** is onze Mainly Pet of the Week met 18 stemmen! 💗`).setFooter({text:'🧪 TEST — avatar als voorbeeldfoto; geen rol of resultaat gewijzigd'});
      await channel.send({embeds:[preview],files:[{attachment:card,name:'pet-of-the-week-test.png'}],allowedMentions:{parse:[]}});
    }
    else return done('Onbekende test.');
    return done(`💗 Test uitgevoerd: ${action}. Bekijk <#${ADMIN}>.`);
  } catch (error) { console.error('MainSquad test:',error); return done('⚠️ Test mislukt. Bekijk de Railway logs.'); }
}
const data = new SlashCommandBuilder().setName('test').setDescription('MainSquad Test Center').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addSubcommand(s=>s.setName('panel').setDescription('Open het testpaneel'));
for (const [id,label] of tests) data.addSubcommand(s=>s.setName(id).setDescription(label));
export default { data, category:'moderation', async execute(interaction, config, client) {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return interaction.reply({content:'Geen toegang.',flags:MessageFlags.Ephemeral});
  const action = interaction.options.getSubcommand();
  if (action !== 'panel') return runTest(interaction,client,action);
  const rows = [tests.slice(0,4),tests.slice(4,8),tests.slice(8)].map(group=>new ActionRowBuilder().addComponents(group.map(([id,label])=>new ButtonBuilder().setCustomId(`mainsquad_test:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary))));
  return interaction.reply({flags:MessageFlags.Ephemeral,embeds:[new EmbedBuilder().setColor('#c27080').setTitle('🛠️ MainSquad Test Center').setDescription('Selecteer een test. Testmeldingen gaan naar het adminchannel.').setFooter({text:'MainlyMaxime • Admin tools'})],components:rows});
}};
