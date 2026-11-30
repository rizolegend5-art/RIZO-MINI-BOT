// RIZO DP STYLE — stylish profile picture: header bar (naam), photo ke beech, niche footer box, alag rang.
//   .dp <naam>                       reply karo kisi photo par -> default purple DP
//   .dp <naam> | <colour> | <layout>  colour: purple|blue|pink|gold|black|green|red
//                                     layout: header (sirf upar naam) | frame (upar+niche) | badge (chhota tag)
//   .dplist                          colours aur layouts ki list
//   .dpname <naam>                   sirf naam ka stylish rang wala card (photo ke baghair)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { cmd } = require('../arslan');

const ffmpegBin = (() => { try { return require('@ffmpeg-installer/ffmpeg').path; } catch (_) { return 'ffmpeg'; } })();
const BOLD = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf'].find(f => fs.existsSync(f));
const SERIF = ['/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf', BOLD].find(f => f && fs.existsSync(f));

// colour themes: header bar, footer bar, text colour, accent line
const THEMES = {
    purple: { header: '0x8a5cf6', footer: '0xffffff', text: '0xffffff', accent: '0xc4b5fd', bg: '0x9b6cff' },
    blue:   { header: '0x1d4ed8', footer: '0xffffff', text: '0xffffff', accent: '0x7cc4ff', bg: '0x2563eb' },
    pink:   { header: '0xdb2777', footer: '0xffffff', text: '0xffffff', accent: '0xffb3d1', bg: '0xf472b6' },
    gold:   { header: '0xb45309', footer: '0x1c1917', text: '0xfde68a', accent: '0xfbbf24', bg: '0xd97706' },
    black:  { header: '0x111111', footer: '0x1f1f1f', text: '0xffffff', accent: '0xa3a3a3', bg: '0x262626' },
    green:  { header: '0x047857', footer: '0xffffff', text: '0xffffff', accent: '0x6ee7b7', bg: '0x10b981' },
    red:    { header: '0x991b1b', footer: '0xffffff', text: '0xffffff', accent: '0xfca5a5', bg: '0xdc2626' }
};
const LAYOUTS = ['header', 'frame', 'badge'];

const tmp = (ext) => path.join(os.tmpdir(), `dp_${crypto.randomBytes(6).toString('hex')}.${ext}`);
const run = (args) => new Promise((resolve, reject) => execFile(ffmpegBin, args, { timeout: 60000 }, (err, so, se) => err ? reject(new Error(String(se || err.message).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 180))) : resolve()));
const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 26);

// build the DP. Output is a square 1080x1080 image, the same proportions WhatsApp uses for profile pictures.
async function buildDp({ name, photo, theme, layout }) {
    const T = THEMES[theme] || THEMES.purple;
    const font = BOLD || SERIF;
    const txt = tmp('txt'); fs.writeFileSync(txt, name);
    const out = tmp('png');
    const src = photo ? ['-i', photo] : ['-f', 'lavfi', '-i', `color=c=${T.bg}:s=1080x1080:d=1`];

    // photo area: square, centred. Header/footer heights depend on layout.
    const headH = layout === 'badge' ? 0 : 230;
    const footH = layout === 'frame' ? 200 : 0;
    const photoH = 1080 - headH - footH;
    const parts = [];
    // with no photo, the solid colour is the "photo" input, so both branches read the same index
    const srcLabel = photo ? '[0:v]' : '[0:v]';
    parts.push(`${srcLabel}scale=w=1080:h=${photoH}:force_original_aspect_ratio=increase,crop=1080:${photoH}[ph]`);
    parts.push(`color=c=${T.bg}:s=1080x1080[base]`);
    parts.push(`[base][ph]overlay=0:${headH}[m1]`);
    let last = '[m1]';
    if (headH) parts.push(`${last}drawbox=x=0:y=0:w=1080:h=${headH}:color=${T.header}:t=fill,drawbox=x=0:y=${headH - 8}:w=1080:h=8:color=${T.accent}:t=fill[m2]`), last = '[m2]';
    if (footH) parts.push(`${last}drawbox=x=0:y=${1080 - footH}:w=1080:h=${footH}:color=${T.footer}:t=fill,drawbox=x=0:y=${1080 - footH}:w=1080:h=6:color=${T.accent}:t=fill[m3]`), last = '[m3]';
    if (layout === 'badge') parts.push(`${last}drawbox=x=40:y=40:w=1000:h=170:color=${T.header}@0.85:t=fill[m4]`), last = '[m4]';

    const titleY = layout === 'badge' ? '40+(170-text_h)/2' : `(${headH}-text_h)/2`;
    const titleSize = layout === 'badge' ? 'h/15' : 'h/12';
    const titleX = layout === 'badge' ? '(w-text_w)/2' : '(w-text_w)/2';
    parts.push(`${last}drawtext=fontfile=${font}:textfile=${txt}:expansion=none:fontcolor=${T.text}:fontsize=${titleSize}:borderw=4:bordercolor=black@0.5:shadowcolor=black@0.6:shadowx=3:shadowy=3:x=${titleX}:y=${titleY}[v]`);

    const fc = parts.join(';');
    const args = ['-y', '-loglevel', 'error', ...src, '-filter_complex', fc, '-map', '[v]', '-frames:v', '1', out];
    try {
        await run(args);
        return fs.readFileSync(out);
    } finally { fs.unlink(txt, () => {}); fs.unlink(out, () => {}); }
}

async function getPhoto(m, tmpFile) {
    if (!m.quoted || !m.quoted.download || !/^(imageMessage|stickerMessage)$/.test(m.quoted.mtype || '')) return null;
    const buf = await m.quoted.download();
    if (!buf || !buf.length) return null;
    fs.writeFileSync(tmpFile, buf);
    return tmpFile;
}
const parseArgs = (q) => {
    const [a, b, c] = String(q || '').split('|').map(x => (x || '').trim());
    const theme = THEMES[(b || '').toLowerCase()] ? b.toLowerCase() : 'purple';
    const layout = LAYOUTS.includes((c || '').toLowerCase()) ? c.toLowerCase() : 'header';
    return { name: clean(a), theme, layout };
};

// ---------------------------------------------------------------- .dp
cmd({ pattern: 'dp', category: 'stylish', react: '🖼️', desc: 'Stylish DP: photo + naam header + rang', use: '.dp Sam | purple | frame   (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const { name, theme, layout } = parseArgs(ctx.q);
    if (!name) return ctx.reply('🖼️ Naam likho.\nMisal: *.dp Sam | pink | frame* (photo ko reply karke)\nRang: purple, blue, pink, gold, black, green, red\nLayout: header, frame, badge\nList: *.dplist*');
    const tf = tmp('jpg');
    try {
        const photo = await getPhoto(m, tf);
        const png = await buildDp({ name, photo, theme, layout });
        await conn.sendMessage(ctx.from, { image: png, caption: `🖼️ *${name}* — ${theme} • ${layout}` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ DP nahi ban saki: ${e.message}`); }
    finally { fs.unlink(tf, () => {}); }
});

// ---------------------------------------------------------------- .dpname (no photo)
cmd({ pattern: 'dpname', category: 'stylish', react: '🪧', desc: 'Naam ka stylish card (photo ke baghair)', use: '.dpname Sam | gold | frame', filename: __filename },
async (conn, mek, m, ctx) => {
    const { name, theme, layout } = parseArgs(ctx.q);
    if (!name) return ctx.reply('🪧 Naam likho.\nMisal: *.dpname Sam | gold | frame*');
    try {
        const png = await buildDp({ name, photo: null, theme, layout });
        await conn.sendMessage(ctx.from, { image: png, caption: `🪧 *${name}*` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ Card nahi ban saka: ${e.message}`); }
});

// ---------------------------------------------------------------- .dplist
cmd({ pattern: 'dplist', category: 'stylish', react: '🎨', desc: 'DP ke rang aur layouts ki list', use: '.dplist', filename: __filename },
async (conn, mek, m, ctx) => {
    await ctx.reply(`🎨 *DP STYLES*\n\n*Rang:* ${Object.keys(THEMES).join(', ')}\n*Layout:*\n• header — upar naam ki patti, photo neeche\n• frame — upar naam, niche footer, beech mein photo\n• badge — photo par chhota naam ka tag\n\nMisal: *.dp Sam | pink | frame* (photo ko reply karke)\nSirf naam: *.dpname Sam | gold*`);
});
