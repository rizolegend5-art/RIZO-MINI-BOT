// RIZO NAME ART — stylish name in Roman/English (and Unicode symbol styles) + name written on a picture.
//   .namefont <naam>        naam ke saare stylish styles (text)
//   .nameart <naam>         reply karo kisi PHOTO par  -> naam uske upar stylish likha jata hai
//   .nameart <naam> | <style>  styles: classic (default) | neon | gold | minimal | script
//   .urdunamefont <naam>    Urdu naam (sirf jab URDU_FONT env set ho — neeche dekho)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { cmd } = require('../arslan');

const ffmpegBin = (() => { try { return require('@ffmpeg-installer/ffmpeg').path; } catch (_) { return 'ffmpeg'; } })();
const BOLD = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf'].find(f => fs.existsSync(f));
const LIGHT = ['/usr/share/fonts/truetype/google-fonts/Poppins-Light.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(f => fs.existsSync(f));
// Urdu needs a real Arabic-script font (Noto Naskh / Nastaliq). Set URDU_FONT=/path/to/font.ttf in Railway.
const URDU_FONT = process.env.URDU_FONT && fs.existsSync(process.env.URDU_FONT) ? process.env.URDU_FONT : null;

// ---------------------------------------------------------------- Unicode styles (text, works everywhere)
const map = (text, up, low, dig) => Array.from(text).map(ch => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(up + c - 65);
    if (c >= 97 && c <= 122) return String.fromCodePoint(low + c - 97);
    if (dig !== undefined && c >= 48 && c <= 57) return String.fromCodePoint(dig + c - 48);
    return ch;
}).join('');
const SMALL = { a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ғ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'s',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ' };
const FLIP = { a:'ɐ',b:'q',c:'ɔ',d:'p',e:'ǝ',f:'ɟ',g:'ƃ',h:'ɥ',i:'ᴉ',j:'ɾ',k:'ʞ',l:'l',m:'ɯ',n:'u',o:'o',p:'d',q:'b',r:'ɹ',s:'s',t:'ʇ',u:'n',v:'ʌ',w:'ʍ',x:'x',y:'ʎ',z:'z' };
const STYLES = [
    ['𝐁𝐨𝐥𝐝',        t => map(t, 0x1D400, 0x1D41A)],
    ['𝘐𝘵𝘢𝘭𝘪𝘤',      t => map(t, 0x1D434, 0x1D44E)],
    ['𝑩𝒐𝒍𝒅 𝑰𝒕𝒂𝒍𝒊𝒄', t => map(t, 0x1D468, 0x1D482)],
    ['𝓢𝓬𝓻𝓲𝓹𝓽',      t => map(t, 0x1D4D0, 0x1D4EA)],
    ['𝔊𝔬𝔱𝔥𝔦𝔠',      t => map(t, 0x1D504, 0x1D51E)],
    ['𝔻𝕠𝕦𝕓𝕝𝕖',      t => map(t, 0x1D538, 0x1D552, 0x1D7D8)],
    ['𝙼𝚘𝚗𝚘',        t => map(t, 0x1D670, 0x1D68A, 0x1D7F6)],
    ['Ⓑⓤⓑⓑⓛⓔ',      t => Array.from(t).map(ch => { const c = ch.codePointAt(0); if (c>=65&&c<=90) return String.fromCodePoint(0x24B6+c-65); if (c>=97&&c<=122) return String.fromCodePoint(0x24D0+c-97); return ch; }).join('')],
    ['ＷＩＤＥ',       t => Array.from(t).map(ch => { const c = ch.codePointAt(0); return c>=33&&c<=126 ? String.fromCodePoint(0xFF01+c-33) : ch; }).join('')],
    ['ˢᵐᵃˡˡ ᶜᵃᵖˢ',   t => Array.from(t.toLowerCase()).map(ch => SMALL[ch] || ch).join('')],
    ['ɥɐᴉʇ',         t => Array.from(t.toLowerCase()).map(ch => FLIP[ch] || ch).reverse().join('')],
    ['★ ' + '{x}' + ' ★', t => `★ ${t} ★`],
    ['✦ {x} ✦',       t => `✦ ${t} ✦`],
    ['♡ {x} ♡',       t => `♡ ${t} ♡`],
    ['『{x}』',       t => `『${t}』`],
    ['꧁ {x} ꧂',      t => `꧁ ${t} ꧂`],
    ['✧･ﾟ: {x} :･ﾟ✧', t => `✧･ﾟ: ${t} :･ﾟ✧`],
    ['⊰ {x} ⊱',       t => `⊰ ${t} ⊱`],
    ['༺ {x} ༻',       t => `༺ ${t} ༻`],
    ['𓆩 {x} 𓆪',      t => `𓆩 ${t} 𓆪`],
    ['ᥫ᭡ {x} ⋆˚✍🏻',  t => `ᥫ᭡ ${t} ⋆˚✍🏻`]
];
const cleanName = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 30);

// ---------------------------------------------------------------- .namefont — all styles as text
cmd({ pattern: 'namefont', category: 'stylish', react: '✍️', desc: 'Naam ke saare stylish fonts (English/Roman)', use: '.namefont Sam', filename: __filename },
async (conn, mek, m, ctx) => {
    const name = cleanName(ctx.q || (m.quoted && m.quoted.text));
    if (!name) return ctx.reply('✍️ Naam likho.\nMisal: *.namefont Sam*');
    const lines = STYLES.map(([label, fn], i) => `*${i + 1}.* ${fn(name)}`).join('\n\n');
    await ctx.reply(`✨ *${name}* — stylish fonts\n\n${lines}\n\n_Jo pasand ho copy kar lo_ 💖`);
});

// ---------------------------------------------------------------- .urdunamefont — Urdu (only if a real Arabic font is configured)
cmd({ pattern: 'urdunamefont', category: 'stylish', react: '🖋️', desc: 'Urdu naam ke stylish styles (font chahiye)', use: '.urdunamefont سمیر', filename: __filename },
async (conn, mek, m, ctx) => {
    const name = cleanName(ctx.q);
    if (!name) return ctx.reply('🖋️ Urdu naam likho.\nMisal: *.urdunamefont سمیر*');
    if (!URDU_FONT) return ctx.reply('⚠️ Urdu image font server par set nahi hai (URDU_FONT). Text wale Urdu styles abhi bhi chalte hain: *.namefont* (Roman ke liye).');
    await ctx.reply('🖋️ Urdu naam image banaya ja raha hai...');
    try {
        const png = await renderImage({ text: name, style: 'urdu' });
        await conn.sendMessage(ctx.from, { image: png, caption: `🖋️ *${name}*` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
});

// ---------------------------------------------------------------- image rendering (ffmpeg drawtext on a photo or on a plain gradient)
const tmp = (ext) => path.join(os.tmpdir(), `na_${crypto.randomBytes(6).toString('hex')}.${ext}`);
const run = (args) => new Promise((resolve, reject) => execFile(ffmpegBin, args, { timeout: 60000 }, (err, so, se) => err ? reject(new Error(String(se || err.message).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 180))) : resolve()));

const LOOK = {
    classic: { color: 'white', border: 'black@0.8', borderw: 6, shadow: 'black@0.7', fontsize: 'h/9' },
    neon:    { color: '0x39ff14', border: '0x003300', borderw: 5, shadow: '0x39ff14@0.6', fontsize: 'h/9' },
    gold:    { color: '0xffd700', border: '0x5a3b00', borderw: 6, shadow: 'black@0.8', fontsize: 'h/9' },
    minimal: { color: 'white', border: 'black@0.35', borderw: 2, shadow: 'black@0.4', fontsize: 'h/11' },
    script:  { color: '0xffc0e0', border: '0x6a0d3d', borderw: 4, shadow: 'black@0.6', fontsize: 'h/10' }
};

async function renderImage({ text, style, photo, look = 'classic' }) {
    const L = LOOK[look] || LOOK.classic;
    const font = (style === 'urdu' ? URDU_FONT : (LIGHT || BOLD)) || BOLD;
    const txtFile = tmp('txt'); fs.writeFileSync(txtFile, text);
    const out = tmp('png');
    const inArgs = photo ? ['-i', photo] : ['-f', 'lavfi', '-i', 'color=c=0x1b1030:s=1080x1080:d=1'];
    const vf = `scale=w=1080:h=1080:force_original_aspect_ratio=increase,crop=1080:1080,` +
        `drawtext=fontfile=${font}:textfile=${txtFile}:expansion=none:fontcolor=${L.color}:fontsize=${L.fontsize}:` +
        `borderw=${L.borderw}:bordercolor=${L.border}:shadowcolor=${L.shadow}:shadowx=4:shadowy=4:` +
        `x=(w-text_w)/2:y=(h-text_h)/2`;
    try {
        await run(['-y', '-loglevel', 'error', ...inArgs, '-frames:v', '1', '-vf', vf, out]);
        return fs.readFileSync(out);
    } finally { fs.unlink(txtFile, () => {}); fs.unlink(out, () => {}); }
}

// ---------------------------------------------------------------- .nameart — name written on a PHOTO (reply) or a plain card
cmd({ pattern: 'nameart', category: 'stylish', react: '🎨', desc: 'Kisi photo par stylish naam likho', use: '.nameart Sam | neon   (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const raw = (ctx.q || '').trim();
    const [namePart, stylePart] = raw.split('|').map(x => (x || '').trim());
    const name = cleanName(namePart);
    const look = ['classic', 'neon', 'gold', 'minimal', 'script'].includes((stylePart || '').toLowerCase()) ? stylePart.toLowerCase() : 'classic';
    if (!name) return ctx.reply('🎨 Naam likho.\nMisal: *.nameart Sam | gold*  (photo ko reply karke)\nStyles: classic, neon, gold, minimal, script');

    let photoBuf = null;
    if (m.quoted && m.quoted.download && /^(imageMessage|stickerMessage)$/.test(m.quoted.mtype || '')) {
        try { photoBuf = await m.quoted.download(); } catch (_) {}
    }
    const photoFile = photoBuf ? tmp('jpg') : null;
    if (photoBuf) fs.writeFileSync(photoFile, photoBuf);
    try {
        const png = await renderImage({ text: name, photo: photoFile, look });
        await conn.sendMessage(ctx.from, { image: png, caption: `🎨 *${name}* — ${look}` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ Image nahi ban saki: ${e.message}`); }
    finally { if (photoFile) fs.unlink(photoFile, () => {}); }
});

cmd({ pattern: 'nameartlist', category: 'stylish', react: '🎨', desc: 'Name-art ke styles ki list', use: '.nameartlist', filename: __filename },
async (conn, mek, m, ctx) => {
    await ctx.reply('🎨 *NAME ART STYLES*\n\n• classic — safed rang, kaala border\n• neon — hara chamakta\n• gold — sunehra\n• minimal — halka aur saaf\n• script — gulabi\n\nMisal: *.nameart Sam | gold* (photo ko reply karke)\nUrdu: *.urdunamefont سمیر* (URDU_FONT set ho to)');
});
