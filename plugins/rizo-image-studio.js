// RIZO IMAGE STUDIO — reply to any PHOTO (or sticker) with one of these commands.
//   Colour:   .imgbw .imgsepia .imgnegate .imgvintage .imgwarm .imgcool .imgvivid .imgpastel .imgglow
//   Light:    .imgbright .imgdark .imgcontrast .imgsoft
//   Effects:  .imgblur .imgsharp .imgpixel .imgemboss .imgsketch .imgneon .imgvignette .imgposter .imgnoise
//   Shape:    .imgrotate .imgflip .imgmirror .imgsquare .imgcircle .imgtiny
//   Frames:   .imgborder <colour>   .imgframe <colour>   (e.g. .imgborder gold)
//   Text:     .imgtext <text>   (text photo ke neeche)
//   Batch:    .imgfix  (auto-enhance: brightness/contrast/sharp ek saath)
//   Info:     .imgstudio  (sab commands ki list)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { cmd } = require('../arslan');

const ffmpegBin = (() => { try { return require('@ffmpeg-installer/ffmpeg').path; } catch (_) { return 'ffmpeg'; } })();
const FONT = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf'].find(f => fs.existsSync(f));
const tmp = (ext) => path.join(os.tmpdir(), `img_${crypto.randomBytes(6).toString('hex')}.${ext}`);
const run = (args) => new Promise((resolve, reject) => execFile(ffmpegBin, args, { timeout: 60000, maxBuffer: 1 << 24 }, (err, so, se) => err ? reject(new Error(String(se || err.message).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 180))) : resolve()));

// a "recipe" is a filter chain or a whole filter_complex; each recipe gets the photo as [0:v]
const COLOURS = { gold: '0xd4a017', black: '0x111111', white: '0xffffff', red: '0xc0392b', blue: '0x2563eb', pink: '0xdb2777', green: '0x059669', purple: '0x7c3aed' };
const RECIPES = {
    imgbw:      { vf: 'hue=s=0,eq=contrast=1.1', label: 'Black & White' },
    imgsepia:   { vf: 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131', label: 'Sepia' },
    imgnegate:  { vf: 'negate', label: 'Negative' },
    imgvintage: { vf: 'curves=preset=vintage,noise=alls=8:allf=t,vignette=PI/4', label: 'Vintage' },
    imgwarm:    { vf: 'colorbalance=rs=0.12:gs=0.03:bs=-0.1,eq=saturation=1.1', label: 'Warm' },
    imgcool:    { vf: 'colorbalance=rs=-0.08:bs=0.12,eq=saturation=1.05', label: 'Cool' },
    imgvivid:   { vf: 'eq=saturation=1.6:contrast=1.12', label: 'Vivid' },
    imgpastel:  { vf: 'eq=saturation=0.6:brightness=0.06,hue=s=0.85', label: 'Pastel' },
    imgglow:    { vf: 'split[a][b];[b]gblur=sigma=12,eq=brightness=0.05[g];[a][g]blend=all_mode=screen:all_opacity=0.5', label: 'Glow', complex: true },
    imgbright:  { vf: 'eq=brightness=0.1', label: 'Bright' },
    imgdark:    { vf: 'eq=brightness=-0.12:gamma=1.1', label: 'Dark mood' },
    imgcontrast:{ vf: 'eq=contrast=1.3', label: 'High contrast' },
    imgsoft:    { vf: 'gblur=sigma=1.2,eq=brightness=0.03', label: 'Soft' },
    imgblur:    { vf: 'boxblur=6:2', label: 'Blur' },
    imgsharp:   { vf: 'unsharp=7:7:1.6', label: 'Sharp' },
    imgpixel:   { vf: 'scale=iw/24:-1:flags=neighbor,scale=iw*24:-1:flags=neighbor', label: 'Pixel art' },
    imgemboss:  { vf: 'convolution=-2 -1 0 -1 1 1 0 1 2:-2 -1 0 -1 1 1 0 1 2:-2 -1 0 -1 1 1 0 1 2:-2 -1 0 -1 1 1 0 1 2:0:0:0:0:128:128:128:128', label: 'Emboss' },
    imgsketch:  { vf: 'hue=s=0,edgedetect=low=0.1:high=0.3,negate', label: 'Sketch' },
    imgneon:    { vf: 'edgedetect=mode=colormix:low=0.1:high=0.4,eq=saturation=2.2:contrast=1.4', label: 'Neon edge' },
    imgvignette:{ vf: 'vignette=PI/3', label: 'Vignette' },
    imgposter:  { vf: 'eq=saturation=1.8,elbg=l=6', label: 'Poster' },
    imgnoise:   { vf: 'noise=alls=18:allf=t', label: 'Grain' },
    imgrotate:  { vf: 'rotate=PI/2:ow=ih:oh=iw', label: 'Rotate 90°' },
    imgflip:    { vf: 'vflip', label: 'Flip' },
    imgmirror:  { vf: 'hflip', label: 'Mirror' },
    imgsquare:  { vf: "scale=w=1080:h=1080:force_original_aspect_ratio=increase,crop=1080:1080", label: 'Square 1080' },
    imgtiny:    { vf: "scale='min(512,iw)':-2", label: 'Tiny 512' }
};

async function getPhoto(m) {
    if (!m.quoted || !m.quoted.download || !/^(imageMessage|stickerMessage)$/.test(m.quoted.mtype || '')) return null;
    return m.quoted.download();
}
async function renderPhoto(buf, vf, { complex = false, extra = [] } = {}) {
    const inp = tmp('jpg'); const out = tmp('png');
    fs.writeFileSync(inp, buf);
    try {
        const args = ['-y', '-loglevel', 'error', '-i', inp, '-frames:v', '1'];
        if (complex) args.push('-filter_complex', vf, '-map', '[out]');
        else args.push('-vf', vf);
        args.push(...extra, out);
        await run(args);
        return fs.readFileSync(out);
    } finally { fs.unlink(inp, () => {}); fs.unlink(out, () => {}); }
}

// ---------------------------------------------------------------- one command per recipe
for (const [pattern, r] of Object.entries(RECIPES)) {
    cmd({ pattern, category: 'imagestudio', react: '🖼️', desc: `${r.label} effect`, use: `.${pattern}  (photo ko reply karo)`, filename: __filename },
    async (conn, mek, m, ctx) => {
        const buf = await getPhoto(m);
        if (!buf) return ctx.reply(`🖼️ Kisi *photo* ko reply karke *.${pattern}* likho.\nList: *.imgstudio*`);
        try {
            const vf = r.complex ? `[0:v]${r.vf}[out]` : r.vf;
            const png = await renderPhoto(buf, vf, { complex: !!r.complex });
            await conn.sendMessage(ctx.from, { image: png, caption: `🖼️ *${r.label}*` }, { quoted: mek });
        } catch (e) { await ctx.reply(`❌ Photo nahi ban saki: ${e.message}`); }
    });
}

// ---------------------------------------------------------------- .imgborder / .imgframe — colour border / frame
cmd({ pattern: 'imgborder', category: 'imagestudio', react: '🖼️', desc: 'Photo ko rang ka border do', use: '.imgborder gold  (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const buf = await getPhoto(m);
    if (!buf) return ctx.reply('🖼️ Photo ko reply karke *.imgborder gold* likho.\nRang: gold, black, white, red, blue, pink, green, purple');
    const key = (ctx.q || 'white').trim().toLowerCase();
    const col = COLOURS[key] || (/^#?[0-9a-f]{6}$/i.test(key) ? '0x' + key.replace('#', '') : COLOURS.white);
    try {
        const vf = `pad=iw+60:ih+60:30:30:color=${col}`;
        const png = await renderPhoto(buf, vf);
        await conn.sendMessage(ctx.from, { image: png, caption: `🖼️ *Border* — ${key}` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
});
cmd({ pattern: 'imgframe', category: 'imagestudio', react: '🪟', desc: 'Photo par double frame', use: '.imgframe gold  (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const buf = await getPhoto(m);
    if (!buf) return ctx.reply('🪟 Photo ko reply karke *.imgframe gold* likho.');
    const key = (ctx.q || 'gold').trim().toLowerCase();
    const col = COLOURS[key] || COLOURS.gold;
    try {
        const vf = `pad=iw+80:ih+80:40:40:color=${col},pad=iw+30:ih+30:15:15:color=black`;
        const png = await renderPhoto(buf, vf);
        await conn.sendMessage(ctx.from, { image: png, caption: `🪟 *Frame* — ${key}` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
});

// ---------------------------------------------------------------- .imgcircle — circular crop (transparent-ish via PNG)
cmd({ pattern: 'imgcircle', category: 'imagestudio', react: '⭕', desc: 'Photo ko gol (circle) crop', use: '.imgcircle  (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const buf = await getPhoto(m);
    if (!buf) return ctx.reply('⭕ Photo ko reply karke *.imgcircle* likho.');
    try {
        // square crop, then a geq alpha mask so pixels outside the circle become transparent
        const vf = "scale=w=800:h=800:force_original_aspect_ratio=increase,crop=800:800,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-400,Y-400),400),255,0)'";
        const png = await renderPhoto(buf, vf);
        await conn.sendMessage(ctx.from, { image: png, caption: '⭕ *Circle*' }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
});

// ---------------------------------------------------------------- .imgtext — text ko photo ke neeche
cmd({ pattern: 'imgtext', category: 'imagestudio', react: '✍️', desc: 'Photo ke neeche text likho', use: '.imgtext Yaadein  (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const buf = await getPhoto(m);
    const text = (ctx.q || '').trim().slice(0, 60);
    if (!buf) return ctx.reply('✍️ Photo ko reply karke *.imgtext <text>* likho.');
    if (!text) return ctx.reply('✍️ Text bhi likho.\nMisal: *.imgtext Yaadein*');
    if (!FONT) return ctx.reply('❌ Font server par nahi hai.');
    const tf = tmp('txt'); fs.writeFileSync(tf, text);
    try {
        const vf = `pad=iw:ih+120:0:0:color=black,drawtext=fontfile=${FONT}:textfile=${tf}:expansion=none:fontcolor=white:fontsize=h/18:x=(w-text_w)/2:y=h-90`;
        const png = await renderPhoto(buf, vf);
        await conn.sendMessage(ctx.from, { image: png, caption: `✍️ ${text}` }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
    finally { fs.unlink(tf, () => {}); }
});

// ---------------------------------------------------------------- .imgfix — auto enhance (brightness + contrast + sharp)
cmd({ pattern: 'imgfix', category: 'imagestudio', react: '🪄', desc: 'Auto-enhance: roshni, contrast aur sharpness ek saath', use: '.imgfix  (photo ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => {
    const buf = await getPhoto(m);
    if (!buf) return ctx.reply('🪄 Photo ko reply karke *.imgfix* likho.');
    try {
        const vf = 'eq=contrast=1.08:brightness=0.03:saturation=1.1,unsharp=5:5:0.8,hqdn3d=1.5:1:2:2';
        const png = await renderPhoto(buf, vf);
        await conn.sendMessage(ctx.from, { image: png, caption: '🪄 *Auto Fix*' }, { quoted: mek });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
});

// ---------------------------------------------------------------- list
cmd({ pattern: 'imgstudio', category: 'imagestudio', react: '🖼️', desc: 'Image studio ki saari commands', use: '.imgstudio', filename: __filename },
async (conn, mek, m, ctx) => {
    const P = require('../config').PREFIX || '.';
    const grp = (title, keys) => `*${title}*\n${keys.map(k => `${P}${k}`).join('  ')}`;
    await ctx.reply(`🖼️ *IMAGE STUDIO*\n_(photo ko reply karke use karo)_\n\n` +
        grp('🎨 Colour', ['imgbw', 'imgsepia', 'imgnegate', 'imgvintage', 'imgwarm', 'imgcool', 'imgvivid', 'imgpastel', 'imgglow']) + '\n\n' +
        grp('💡 Light', ['imgbright', 'imgdark', 'imgcontrast', 'imgsoft', 'imgfix']) + '\n\n' +
        grp('✨ Effects', ['imgblur', 'imgsharp', 'imgpixel', 'imgemboss', 'imgsketch', 'imgneon', 'imgvignette', 'imgposter', 'imgnoise']) + '\n\n' +
        grp('🔲 Shape & Frame', ['imgrotate', 'imgflip', 'imgmirror', 'imgsquare', 'imgcircle', 'imgtiny', 'imgborder gold', 'imgframe gold']) + '\n\n' +
        grp('✍️ Text', ['imgtext Yaadein']));
});
