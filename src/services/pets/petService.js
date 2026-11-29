import { pgDb } from '../../utils/postgresDatabase.js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { randomInt } from 'node:crypto';

export const PET_CHANNEL_ID = '1467872818703106234';
export const PET_ROLE_ID = '1576454190438420541';
export const MAIN_ROLE_ID = '1225514969270059061';
let schemaPool, schemaPromise;
export async function petPool() {
  const pool = pgDb.pool;
  if (!pool) throw new Error('Mainly Pets requires PostgreSQL');
  if (schemaPool !== pool) { schemaPool = pool; schemaPromise = undefined; }
  if (!schemaPromise) schemaPromise = pool.query(`
    CREATE TABLE IF NOT EXISTS mainly_pet_entries (
      id BIGSERIAL PRIMARY KEY, guild_id TEXT NOT NULL, week DATE NOT NULL,
      owner_id TEXT NOT NULL, pet_name TEXT NOT NULL, photo BYTEA NOT NULL,
      UNIQUE(guild_id, week, owner_id), UNIQUE(guild_id, week, id));
    CREATE TABLE IF NOT EXISTS mainly_pet_votes (
      guild_id TEXT NOT NULL, week DATE NOT NULL, voter_id TEXT NOT NULL,
      entry_id BIGINT NOT NULL, PRIMARY KEY(guild_id, week, voter_id),
      FOREIGN KEY(guild_id, week, entry_id) REFERENCES mainly_pet_entries(guild_id, week, id));
    CREATE TABLE IF NOT EXISTS mainly_pet_results (
      guild_id TEXT NOT NULL, week DATE NOT NULL, entry_id BIGINT,
      votes INTEGER NOT NULL DEFAULT 0, announced BOOLEAN NOT NULL DEFAULT FALSE,
      PRIMARY KEY(guild_id, week),
      FOREIGN KEY(guild_id, week, entry_id) REFERENCES mainly_pet_entries(guild_id, week, id));
  `).catch(error => { schemaPromise = undefined; throw error; });
  await schemaPromise;
  return pool;
}

// The contest week is the local Monday date, independent of DST.
export function petWeek(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone:'Europe/Brussels', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(now).map(p => [p.type,p.value]));
  const date = new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day));
  const day = (date.getUTCDay()+6)%7;
  date.setUTCDate(date.getUTCDate()-day);
  const minutes = +parts.hour*60 + +parts.minute;
  const week = date.toISOString().slice(0,10);
  const phase = week < '2026-11-30' ? 'pending' : day===0 && minutes<540 ? 'pending' :
    day<6 || minutes<540 ? 'submit' :
    minutes<1200 ? 'vote' : 'closed';
  return { week, phase };
}

async function transaction(guildId, week, fn) {
  const db = await (await petPool()).connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`mainly-pets:${guildId}:${week}`]);
    const result = await fn(db);
    await db.query('COMMIT'); return result;
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  finally { db.release(); }
}

export async function preparePetPhoto(attachment) {
  if (!attachment || !/^image\/(png|jpeg|webp|gif)$/i.test(attachment.contentType || '') || attachment.size > 8*1024*1024) throw new Error('Kies een PNG, JPG, WEBP of GIF van maximaal 8 MB.');
  const url = new URL(attachment.url);
  if (url.protocol !== 'https:' || !['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname)) throw new Error('Ongeldige afbeelding.');
  const response = await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if (!response.ok) throw new Error('Foto downloaden mislukt.');
  const chunks=[]; let bytes=0;
  for await (const chunk of response.body) { bytes+=chunk.length; if(bytes>8*1024*1024) throw new Error('Foto te groot.'); chunks.push(Buffer.from(chunk)); }
  if (!attachment.width || !attachment.height || attachment.width*attachment.height>24000000) throw new Error('Foto heeft een te hoge resolutie.');
  const image=await loadImage(Buffer.concat(chunks));
  if(image.width*image.height>24000000) throw new Error('Foto heeft een te hoge resolutie.');
  const scale=Math.min(1,1600/Math.max(image.width,image.height));
  const canvas=createCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
  const ctx=canvas.getContext('2d'); ctx.fillStyle='#ffe1e2'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas.toBuffer('image/jpeg', 85);
}

export async function submitPet(guildId, ownerId, name, attachment) {
  const initial=petWeek();
  if(initial.phase!=='submit') throw new Error('Inzenden kan vanaf maandag 09:00 tot zondag 09:00.');
  name=String(name).trim(); if(!name || name.length>60) throw new Error('Gebruik een naam van maximaal 60 tekens.');
  const photo=await preparePetPhoto(attachment);
  return transaction(guildId,initial.week,async db=>{
    const current=petWeek(); if(current.week!==initial.week || current.phase!=='submit') throw new Error('Inzendingen zijn gesloten.');
    const {rows}=await db.query(`INSERT INTO mainly_pet_entries(guild_id,week,owner_id,pet_name,photo) VALUES($1,$2,$3,$4,$5) ON CONFLICT(guild_id,week,owner_id) DO NOTHING RETURNING id`,[guildId,initial.week,ownerId,name,photo]);
    if(!rows.length) throw new Error('Je hebt deze week al een huisdier aangemeld.');
    return {id:rows[0].id,week:initial.week,photo};
  });
}
export async function listPets(guildId,week=petWeek().week) {
  const {rows}=await (await petPool()).query('SELECT id,owner_id,pet_name,photo FROM mainly_pet_entries WHERE guild_id=$1 AND week=$2 ORDER BY id',[guildId,week]); return rows;
}
export async function votePet(guildId,voterId,week,entryId) {
  if(!/^\d+$/.test(String(entryId))) throw new Error('Ongeldige deelnemer.');
  return transaction(guildId,week,async db=>{
    const current=petWeek(); if(current.week!==week || current.phase!=='vote') throw new Error('Deze stemming is niet geopend.');
    const count=await db.query('SELECT count(*)::int AS total FROM mainly_pet_entries WHERE guild_id=$1 AND week=$2',[guildId,week]);
    if(count.rows[0].total<2) throw new Error('Deze week is geen stemming nodig.');
    const {rows}=await db.query('SELECT owner_id FROM mainly_pet_entries WHERE guild_id=$1 AND week=$2 AND id=$3',[guildId,week,entryId]);
    if(!rows.length) throw new Error('Deelnemer niet gevonden.');
    if(rows[0].owner_id===voterId) throw new Error('Je mag niet op je eigen huisdier stemmen.');
    const result=await db.query('INSERT INTO mainly_pet_votes VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[guildId,week,voterId,entryId]);
    if(!result.rowCount) throw new Error('Je hebt deze week al gestemd.');
  });
}
export async function closePetWeek(guildId,week) {
  return transaction(guildId,week,async db=>{
    const current=petWeek(); if(week>current.week || (week===current.week && current.phase!=='closed')) throw new Error('De stemming is nog niet afgelopen.');
    const existing=await db.query('SELECT * FROM mainly_pet_results WHERE guild_id=$1 AND week=$2',[guildId,week]);
    if(existing.rowCount) return existing.rows[0];
    const {rows}=await db.query(`SELECT e.id,count(v.voter_id)::int AS votes FROM mainly_pet_entries e LEFT JOIN mainly_pet_votes v ON v.guild_id=e.guild_id AND v.week=e.week AND v.entry_id=e.id WHERE e.guild_id=$1 AND e.week=$2 GROUP BY e.id ORDER BY votes DESC`,[guildId,week]);
    const tied=rows.filter(r=>r.votes>0 && r.votes===rows[0]?.votes);
    const winner=rows.length===1?rows[0]:tied.length?tied[randomInt(tied.length)]:null;
    const result=await db.query('INSERT INTO mainly_pet_results(guild_id,week,entry_id,votes) VALUES($1,$2,$3,$4) RETURNING *',[guildId,week,winner?.id??null,winner?.votes??0]); return result.rows[0];
  });
}
