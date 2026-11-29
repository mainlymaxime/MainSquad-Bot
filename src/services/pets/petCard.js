import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';

for (const [file, alias] of [['Higuen Serif.otf', 'PetHiguen'], ['poppins.regular.ttf', 'PetPoppins']]) {
  if (!GlobalFonts.registerFromPath(fileURLToPath(new URL(`../../assets/fonts/${file}`, import.meta.url)), alias)) {
    throw new Error(`Pet font registration failed: ${file}`);
  }
}

function cover(ctx, image, x, y, w, h) {
  const scale = Math.max(w / image.width, h / image.height);
  const sw = w / scale, sh = h / scale;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
}

async function getImage(source) {
  if (Buffer.isBuffer(source)) return loadImage(source);
  const url = new URL(source);
  if (url.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) throw new Error('Ongeldige Discord-afbeelding');
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!response.ok) throw new Error(`Image HTTP ${response.status}`);
  const chunks = []; let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 10 * 1024 * 1024) throw new Error('Afbeelding is groter dan 10 MB');
    chunks.push(Buffer.from(chunk));
  }
  return loadImage(Buffer.concat(chunks));
}

export async function createPetCard(member, petName, votes, petPhoto) {
  const template = await loadImage(fileURLToPath(new URL('../../assets/pets/pet-of-the-week.png', import.meta.url)));
  const canvas = createCanvas(template.width, template.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(template, 0, 0);
  ctx.scale(template.width / 1649, template.height / 928);
  const [avatar, photo] = await Promise.all([
    getImage(member.displayAvatarURL({ extension: 'png', size: 512, forceStatic: true })),
    getImage(petPhoto),
  ]);
  ctx.save(); ctx.beginPath(); ctx.arc(227, 310, 124, 0, Math.PI * 2); ctx.clip();
  cover(ctx, avatar, 103, 186, 248, 248); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.roundRect(448, 150, 1084, 610, 22); ctx.clip();
  cover(ctx, photo, 448, 150, 1084, 610); ctx.restore();
  function text(value, x, y, size, maxWidth, font) {
    value = String(value).normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#c27080';
    do { ctx.font = `${size}px "${font}", "PetPoppins", sans-serif`; if (ctx.measureText(value).width <= maxWidth || size <= 14) break; size--; } while (true);
    ctx.fillText(value, x, y, maxWidth);
  }
  text(member.user.username, 227, 520, 45, 365, 'PetHiguen');
  if (Number(votes) > 0) text(`${Number(votes).toLocaleString('nl-NL')} ${Number(votes) === 1 ? 'stem' : 'stemmen'}`, 227, 620, 32, 365, 'PetPoppins');
  text(petName, 990, 838, 76, 1050, 'PetHiguen');
  return canvas.toBuffer('image/png');
}
