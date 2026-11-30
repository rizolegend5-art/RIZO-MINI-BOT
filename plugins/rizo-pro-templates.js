// RIZO PRO TEMPLATES — reply to a video, then use one of these commands:
//   .vtsmart    video ke rang/roshni ke mutabiq khud-ba-khud effects (auto grade)
//   .vtiphone   iPhone style: natural colour + clarity + halka vignette
//   .vtiphone7  iPhone 7 style: warm tone + thoda film grain + soft
//   .vtmixer    original video aur stylized look ko 50/50 mix (double exposure feel)
//   .vtgreen    green screen hatao, subject ko solid rang (black/navy/white/#hex) par rakho
//   .vtsmooth   skin aur noise smooth karna (grain kam, detail barqarar)
//   .vtcinepro  cinematic 2-step: colour grade + letterbox + soft fade in/out
// Har command ke baad likhai bhi de sakte ho: .vtiphone Yaadein
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { cmd } = require('../arslan');

const ffmpegBin = (() => { try { return require('@ffmpeg-installer/ffmpeg').path; } catch (_) { return 'ffmpeg'; } })();
const FONT = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'].find(f => fs.existsSync(f)) || null;
const SCALE = "scale='min(960,iw)':-2:flags=bicubic";

// ---------------------------------------------------------------- analysis: pick the grade from the video's own brightness/colour
// We sample frames with ffmpeg's signalstats and choose a grade: dark video -> lift shadows,
// washed-out -> add contrast, over-saturated -> calm, neutral -> gentle warm. Result is per-video, not a fixed look.
function analyse(file) {
    return new Promise((resolve) => execFile(ffmpegBin, ['-hide_banner', '-i', file, '-t', '8', '-vf', 'signalstats,metadata=mode=print:file=-', '-f', 'null', '-'], { timeout: 45000, maxBuffer: 1 << 24 }, (err, so, se) => {
        const txt = String(so || '') + String(se || '');
        const grab = (key) => { const m = new RegExp(`lavfi\\.signalstats\\.${key}=([0-9.]+)`).exec(txt); return m ? parseFloat(m[1]) : null; };
        const yavg = grab('YAVG'), sat = grab('SATAVG'), ylow = grab('YLOW'), yhigh = grab('YHIGH');
        resolve({ yavg: yavg ?? 128, sat: sat ?? 40, range: (yhigh ?? 235) - (ylow ?? 16) });
    }));
}
// turn analysis into a small ffmpeg filter chain
function autoGrade(a) {
    const parts = [];
    if (a.yavg < 95) parts.push('eq=brightness=0.07:gamma=1.15');           // dark -> lift
    else if (a.yavg > 170) parts.push('eq=brightness=-0.04:gamma=0.95');   // bright -> pull down
    if (a.range < 150) parts.push('eq=contrast=1.12');                      // flat -> contrast
    if (a.sat < 25) parts.push('eq=saturation=1.2');                        // washed -> colour
    else if (a.sat > 70) parts.push('eq=saturation=0.92');                  // too loud -> calm
    parts.push('colorbalance=rs=0.04:bs=-0.03');                            // a touch of warmth everywhere
    return parts.join(',');
}

const run = (args, timeout = 240000) => new Promise((resolve, reject) => execFile(ffmpegBin, args, { timeout, maxBuffer: 1 << 24 }, (err, so, se) => err ? reject(new Error(String(se || err.message).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 180))) : resolve()));
const probe = (file) => new Promise((resolve) => execFile(ffmpegBin, ['-hide_banner', '-i', file], { timeout: 30000 }, (err, so, se) => {
    const t = String(se || ''); const d = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(t);
    resolve({ audio: /Audio:/.test(t), video: /Video:/.test(t), dur: d ? (+d[1]) * 3600 + (+d[2]) * 60 + parseFloat(d[3]) : 0 });
}));
const tmp = (ext) => path.join(os.tmpdir(), `pro_${crypto.randomBytes(6).toString('hex')}.${ext}`);
let busy = 0;

async function getVideo(m) {
    if (!m.quoted || !m.quoted.download || !/^(videoMessage|documentMessage)$/.test(m.quoted.mtype || '')) return null;
    const mt = (m.quoted.msg && m.quoted.msg.mimetype) || '';
    if (m.quoted.mtype === 'documentMessage' && !/^video\//.test(mt)) return null;
    const size = Number((m.quoted.msg && m.quoted.msg.fileLength) || 0);
    if (size > 45 * 1024 * 1024) throw new Error('Video bohat bari hai (45 MB se kam rakho)');
    return m.quoted.download();
}
const caption = (text, file) => {
    if (!text || !FONT) return '';
    fs.writeFileSync(file, text.slice(0, 70));
    return `,drawtext=fontfile=${FONT}:textfile=${file}:expansion=none:fontcolor=white:fontsize=h/17:box=1:boxcolor=black@0.45:boxborderw=12:x=(w-text_w)/2:y=h-text_h-h/10`;
};

// one generic worker: download, probe, build the args, encode, send back
async function work(conn, mek, m, ctx, name, build) {
    if (busy >= 2) return ctx.reply('⏳ Abhi 2 videos ban rahi hain, thori der baad try karo.');
    let inBuf;
    try { inBuf = await getVideo(m); } catch (e) { return ctx.reply(`❌ ${e.message}`); }
    if (!inBuf) return ctx.reply(`🎬 Kisi *video* ko reply karke *.${name}* likho.\nList: *.vtemplate* (aur ye naye: *.vtsmart .vtiphone .vtiphone7 .vtmixer .vtgreen .vtsmooth .vtcinepro*)`);
    busy++;
    const files = [];
    try {
        conn.sendMessage(ctx.from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const inp = tmp('mp4'); files.push(inp); fs.writeFileSync(inp, inBuf);
        const info = await probe(inp);
        if (!info.video) throw new Error('Yeh video file nahi lagti');
        const out = tmp('mp4'); files.push(out);
        const txt = tmp('txt'); files.push(txt);
        const cap = (ctx.q || '').trim();
        const args = await build({ inp, out, info, cap, txt, ctx });
        await run(args);
        const size = fs.statSync(out).size;
        if (size > 60 * 1024 * 1024) throw new Error('Output bohat bara ho gaya, chhoti video bhejo');
        await conn.sendMessage(ctx.from, { video: fs.readFileSync(out), mimetype: 'video/mp4', caption: args.__label || `✨ *${name}*` }, { quoted: mek });
        conn.sendMessage(ctx.from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (e) { await ctx.reply(`❌ Video edit nahi ho saki: ${e.message}`); }
    finally { busy--; for (const f of files) fs.unlink(f, () => {}); }
}

// common encode tail
const encodeArgs = (info, out, vf, extra = []) => {
    const a = ['-y', '-loglevel', 'error', '-i', null, '-t', '60'];
    return { a, tail: ['-vf', vf, ...extra, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', ...(info.audio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), '-movflags', '+faststart', out] };
};
const finish = (inp, info, out, vf, extra, label) => {
    const args = ['-y', '-loglevel', 'error', '-i', inp, '-t', '60', '-vf', vf, ...(extra || []), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', ...(info.audio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), '-movflags', '+faststart', out];
    args.__label = label;
    return args;
};

// ---------------------------------------------------------------- 1. .vtsmart — analysis-driven auto grade
cmd({ pattern: 'vtsmart', category: 'videotemplates', react: '🧠', desc: 'Video dekh kar khud effects lagata hai (auto grade)', use: '.vtsmart (video ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtsmart', async ({ inp, out, info, cap, txt, ctx }) => {
    const a = await analyse(inp);
    const grade = autoGrade(a);
    const vf = `${SCALE},${grade}${caption(cap, txt)},format=yuv420p`;
    return finish(inp, info, out, vf, [], `🧠 *Smart Auto* — video ke mutabiq grade (brightness ${Math.round(a.yavg)}, colour ${Math.round(a.sat)})`);
}));

// ---------------------------------------------------------------- 2. .vtiphone — natural iPhone look
cmd({ pattern: 'vtiphone', category: 'videotemplates', react: '📱', desc: 'iPhone style: natural colour + clarity + vignette', use: '.vtiphone (video ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtiphone', async ({ inp, out, info, cap, txt }) => {
    const vf = `${SCALE},eq=contrast=1.06:saturation=1.08:gamma=1.02,unsharp=5:5:0.6,vignette=PI/5${caption(cap, txt)},format=yuv420p`;
    return finish(inp, info, out, vf, [], '📱 *iPhone Style*');
}));

// ---------------------------------------------------------------- 3. .vtiphone7 — iPhone 7 look (warm, soft, a bit of film grain)
cmd({ pattern: 'vtiphone7', category: 'videotemplates', react: '📷', desc: 'iPhone 7 style: warm tone, soft, halka grain', use: '.vtiphone7 (video ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtiphone7', async ({ inp, out, info, cap, txt }) => {
    const vf = `${SCALE},colorbalance=rs=0.08:gs=0.02:bs=-0.07:rm=0.05,eq=saturation=1.05:contrast=1.03,hqdn3d=2:1:3:3,noise=alls=6:allf=t,vignette=PI/4.5${caption(cap, txt)},format=yuv420p`;
    return finish(inp, info, out, vf, [], '📷 *iPhone 7 Style*');
}));

// ---------------------------------------------------------------- 4. .vtmixer — double exposure: original + stylized, 50/50
cmd({ pattern: 'vtmixer', category: 'videotemplates', react: '🌀', desc: 'Original aur stylized look ko mix karo (double exposure)', use: '.vtmixer (video ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtmixer', async ({ inp, out, info, cap, txt }) => {
    const fc = `[0:v]${SCALE},split[a][b];[b]eq=saturation=1.5:contrast=1.18,hue=h=12,colorbalance=bs=0.15:rs=0.08[s];[a][s]blend=all_mode=overlay:all_opacity=0.45,vignette=PI/5${caption(cap, txt)},format=yuv420p[v]`;
    const args = ['-y', '-loglevel', 'error', '-i', inp, '-t', '60', '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p'];
    args.push(...(info.audio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), '-movflags', '+faststart', out);
    args.__label = '🌀 *Mixer* — original + stylized 50/50';
    return args;
}));

// ---------------------------------------------------------------- 5. .vtgreen — green screen smoothing + background blur
cmd({ pattern: 'vtgreen', category: 'videotemplates', react: '🟢', desc: 'Green screen hata kar subject ko solid background par rakho', use: '.vtgreen [rang]  (green screen video ko reply karo, rang: black/navy/white/#hex)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtgreen', async ({ inp, out, info, cap, txt, ctx }) => {
    // green is cut out with chromakey (alpha), the edge is cleaned with despill, and the subject is placed
    // over a SOLID colour (a blurred copy would still show the green, so it is not used here).
    const COLOURS = { black: '0x101010', navy: '0x0b1f3a', white: '0xf5f5f5', red: '0x7a0f14', purple: '0x2a1247' };
    const want = ((ctx.q || '').trim().split(/\s+/)[0] || '').toLowerCase();
    const bg = COLOURS[want] || (/^#?[0-9a-f]{6}$/i.test(want) ? '0x' + want.replace('#', '') : COLOURS.navy);
    const fc = `[0:v]${SCALE},format=yuva420p,chromakey=0x00b140:0.2:0.1,despill=type=green:mix=0.6:expand=0.4[k];color=c=${bg}:s=960x540[bg];[bg][k]overlay=format=auto:shortest=1,format=yuv420p${caption(cap, txt)}[v]`;
    const args = ['-y', '-loglevel', 'error', '-i', inp, '-t', '60', '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p'];
    args.push(...(info.audio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), '-movflags', '+faststart', out);
    args.__label = `🟢 *Green Remove* — background: ${want || 'navy'}`;
    return args;
}));

// ---------------------------------------------------------------- 6. .vtsmooth — skin / noise smoothing, detail kept
cmd({ pattern: 'vtsmooth', category: 'videotemplates', react: '✨', desc: 'Skin aur noise smooth, detail barqarar', use: '.vtsmooth (video ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtsmooth', async ({ inp, out, info, cap, txt }) => {
    const vf = `${SCALE},hqdn3d=3:2:5:4,smartblur=1.2:0.3:-3,unsharp=3:3:0.4,eq=contrast=1.02${caption(cap, txt)},format=yuv420p`;
    return finish(inp, info, out, vf, [], '✨ *Smooth*');
}));

// ---------------------------------------------------------------- 7. .vtcinepro — cinematic 2-step + letterbox + fades
cmd({ pattern: 'vtcinepro', category: 'videotemplates', react: '🎞️', desc: 'Cinematic: grade + letterbox + fade in/out', use: '.vtcinepro (video ko reply karo)', filename: __filename },
async (conn, mek, m, ctx) => work(conn, mek, m, ctx, 'vtcinepro', async ({ inp, out, info, cap, txt }) => {
    const dur = info.dur || 6;
    const fadeOut = Math.max(0, dur - 1.2).toFixed(2);
    const vf = `${SCALE},colorbalance=rs=-0.05:bs=0.09:rh=0.06:bh=-0.06,eq=contrast=1.12:saturation=0.95,drawbox=x=0:y=0:w=iw:h=ih*0.11:color=black:t=fill,drawbox=x=0:y=ih*0.89:w=iw:h=ih*0.11:color=black:t=fill,fade=t=in:st=0:d=0.8,fade=t=out:st=${fadeOut}:d=1.0,vignette=PI/6${caption(cap, txt)},format=yuv420p`;
    return finish(inp, info, out, vf, info.audio ? ['-af', `afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeOut}:d=1.0`] : [], '🎞️ *Cine Pro*');
}));

// ---------------------------------------------------------------- list
cmd({ pattern: 'vtpro', category: 'videotemplates', react: '🎬', desc: 'Naye pro templates ki list', use: '.vtpro', filename: __filename },
async (conn, mek, m, ctx) => {
    const P = require('../config').PREFIX || '.';
    await ctx.reply(`╭────〔 🎬 *PRO TEMPLATES* 〕────╮\n│ ✦ ${P}vtsmart    🧠 video ke mutabiq auto effects\n│ ✦ ${P}vtiphone   📱 iPhone style\n│ ✦ ${P}vtiphone7  📷 iPhone 7 style (warm + grain)\n│ ✦ ${P}vtmixer    🌀 original + stylized mix\n│ ✦ ${P}vtgreen    🟢 green hatao (black/navy/white/#hex)\n│ ✦ ${P}vtsmooth   ✨ skin/noise smooth\n│ ✦ ${P}vtcinepro  🎞️ cinematic + fade\n╰──────────────────────╯\n\n🎞️ Video ko reply karo, aur likhai ke liye: *${P}vtiphone7 Yaadein*`);
});
