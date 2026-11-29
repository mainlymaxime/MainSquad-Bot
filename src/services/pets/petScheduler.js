import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, AttachmentBuilder } from 'discord.js';
import { PET_CHANNEL_ID, PET_ROLE_ID, petPool, petWeek, closePetWeek } from './petService.js';
import { createPetCard } from './petCard.js';
import { logger } from '../../utils/logger.js';

let timer, running = false;
const mentions = { parse: [], users: [], roles: [] };
const embed = (title, description, marker) => new EmbedBuilder().setColor('#c27080').setTitle(title).setDescription(description).setFooter({ text: marker });

async function tick(client) {
  if (running || !client.isReady()) return;
  running = true;
  try {
    const pool = await petPool();
    await pool.query(`CREATE TABLE IF NOT EXISTS mainly_pet_announcements (guild_id TEXT NOT NULL, week DATE NOT NULL, phase TEXT NOT NULL, message_id TEXT NOT NULL, PRIMARY KEY(guild_id,week,phase))`);
    const channel = await client.channels.fetch(PET_CHANNEL_ID);
    if (!channel?.isTextBased() || !channel.guild) return;
    const guild = channel.guild;
    const db = await pool.connect();
    try {
      const lock = await db.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [`pet-scheduler:${guild.id}`]);
      if (!lock.rows[0].locked) return;
      try {
        const { week, phase } = petWeek();
        if (week < '2026-11-30') return;
        async function publish(w, kind, payload) {
          const args = [guild.id,w,kind];
          const existing = await db.query('SELECT message_id FROM mainly_pet_announcements WHERE guild_id=$1 AND week=$2 AND phase=$3',args);
          if (existing.rowCount) return existing.rows[0].message_id;
          const marker = `Mainly Pets • ${w} • ${kind}`;
          const recent = await channel.messages.fetch({limit:100});
          const found = recent.find(m => m.author.id===client.user.id && m.embeds.some(e=>e.footer?.text===marker));
          const message = found || await channel.send({...payload(marker), allowedMentions:mentions});
          await db.query('INSERT INTO mainly_pet_announcements VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[...args,message.id]);
          return message.id;
        }
        async function disable(w, kind) {
          const {rows} = await db.query('SELECT message_id FROM mainly_pet_announcements WHERE guild_id=$1 AND week=$2 AND phase=$3',[guild.id,w,kind]);
          if (!rows.length) return;
          const message = await channel.messages.fetch(rows[0].message_id).catch(e=>{if(e.code===10008)return null;throw e;});
          if(message?.components.length) await message.edit({components:[],allowedMentions:mentions});
        }
        if (phase==='submit') await publish(week,'submit',marker=>({embeds:[embed('🐾 Mainly Pet of the Week!','Een nieuwe week, een nieuwe kans om jouw huisdiertje in de spotlight te zetten! 💗\n\nStuur jouw favoriete foto in. Aanmelden kan tot zondag 09:00.',marker)],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`pet_submit:${week}`).setLabel('Mijn huisdier aanmelden').setEmoji('📸').setStyle(ButtonStyle.Primary))]}));
        if (phase==='vote') {
          await disable(week,'submit');
          const {rows:[count]} = await db.query('SELECT count(*)::int AS total FROM mainly_pet_entries WHERE guild_id=$1 AND week=$2',[guild.id,week]);
          if(count.total>=2) await publish(week,'vote',marker=>({embeds:[embed('🗳️ De stembussen zijn geopend!','Kies jouw favoriete huisdiertje! Je kunt anoniem stemmen tot vanavond 20:00. 🐾',marker)],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`pet_vote:${week}:page:0`).setLabel('Breng je stem uit').setEmoji('🐾').setStyle(ButtonStyle.Success))]}));
        }
        const {rows: pending} = await db.query(`SELECT DISTINCT week::text AS week FROM mainly_pet_entries WHERE guild_id=$1 AND week<$2 AND week>=DATE '2026-11-30' UNION SELECT week::text FROM mainly_pet_announcements WHERE guild_id=$1 AND week<$2 AND week>=DATE '2026-11-30' ORDER BY week`,[guild.id,week]);
        const weeks = pending.map(r=>r.week);
        if(phase==='closed') weeks.push(week);
        for(const w of weeks) {
          const result = await closePetWeek(guild.id,w);
          if(result.announced) continue;
          await disable(w,'submit'); await disable(w,'vote');
          const {rows:[winner]} = result.entry_id ? await db.query('SELECT owner_id,pet_name,photo FROM mainly_pet_entries WHERE id=$1',[result.entry_id]) : {rows:[]};
          if(!winner) {
            await db.query('UPDATE mainly_pet_results SET announced=TRUE WHERE guild_id=$1 AND week=$2',[guild.id,w]);
            continue;
          }
          const member = winner ? await guild.members.fetch(winner.owner_id).catch(e=>{if(e.code===10007)return null;throw e;}) : null;
          let card;
          if(member) card = await createPetCard(member,winner.pet_name,result.votes,winner.photo);
          const role = await guild.roles.fetch(PET_ROLE_ID);
          if(!role) throw new Error('Proud Pet Parent role not found');
          await guild.members.fetch();
          for(const old of role.members.values()) if(member && old.id!==member.id) await old.roles.remove(role);
          if(member && !member.roles.cache.has(role.id)) await member.roles.add(role);
          await publish(w,'winner',marker=>({embeds:[embed(winner?'🏆 We hebben een winnaar!':'🐾 De stemming is gesloten!',winner?`Gefeliciteerd <@${winner.owner_id}>! **${winner.pet_name}** is onze Mainly Pet of the Week${result.votes===0?' als enige deelnemer':` met ${result.votes} ${result.votes===1?'stem':'stemmen'}`}! 💗`:'Deze week zijn er geen geldige stemmen uitgebracht. Volgende week proberen we het opnieuw!',marker)],...(card?{files:[new AttachmentBuilder(card,{name:'pet-of-the-week.png'})]}:{})}));
          await db.query('UPDATE mainly_pet_results SET announced=TRUE WHERE guild_id=$1 AND week=$2',[guild.id,w]);
        }
      } finally { await db.query('SELECT pg_advisory_unlock(hashtext($1))',[`pet-scheduler:${guild.id}`]); }
    } finally { db.release(); }
  } catch(error) { logger.error('Mainly Pets scheduler:',error); }
  finally { running=false; }
}
export function startPetScheduler(client) {
  if(timer) return;
  void tick(client);
  timer=setInterval(()=>void tick(client),30000);
  timer.unref?.();
}
