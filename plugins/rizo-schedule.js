// RIZO SCHEDULE — group mein roz ke set time (Pakistan) par message khud chala jata hai.
//   .schedule add 07:30 Subah bakhair! 🌅     .schedule list     .schedule del <number>
const fs = require('fs'); const path = require('path');
const { cmd } = require('../arslan');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'db');
try { fs.mkdirSync(DATA, { recursive: true }); } catch (_) {}
const FILE = path.join(DATA, 'schedule.json');
let S = {}; try { S = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) {}
const CONNS = new Map();
let t; const save = () => { clearTimeout(t); t = setTimeout(() => { try { fs.writeFileSync(FILE, JSON.stringify(S)); } catch (_) {} }, 300); if (t.unref) t.unref(); };
const karachi = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }; };
const validHM = (s) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(s || '');
const SENT = new Set();

cmd({ pattern: 'schedule', category: 'group', react: '🗓️', desc: 'Group mein roz ka auto message', use: '.schedule add 07:30 Subah bakhair', filename: __filename },
async (conn, mek, m, ctx) => {
    if (!ctx.isGroup) return ctx.reply('❌ Sirf group mein.');
    if (!ctx.isAdmins && !ctx.isOwner) return ctx.reply('⛔ Sirf group admin schedule set kar sakta hai.');
    const raw = (ctx.q || '').trim();
    const [sub, ...rest] = raw.split(/\s+/);
    CONNS.set(ctx.from, conn);
    if (sub === 'list') {
        const rows = S[ctx.from] || [];
        if (!rows.length) return ctx.reply('🗓️ Koi schedule nahi. *.schedule add 07:30 text*');
        return ctx.reply(`🗓️ *SCHEDULES*\n\n${rows.map((r, i) => `${i + 1}. ${r.time} — ${r.text}`).join('\n')}`);
    }
    if (sub === 'del') {
        const i = parseInt(rest[0], 10) - 1; const rows = S[ctx.from] || [];
        if (!(i >= 0 && i < rows.length)) return ctx.reply('❌ Sahi number likho (*.schedule list* dekh kar).');
        rows.splice(i, 1); S[ctx.from] = rows; save(); return ctx.reply('✅ Schedule hata diya.');
    }
    if (sub === 'add') {
        const time = rest[0]; const text = rest.slice(1).join(' ').trim();
        if (!validHM(time)) return ctx.reply('❌ Waqt 24-ghante mein likho. Misal: *.schedule add 07:30 Subah bakhair!*');
        if (!text) return ctx.reply('❌ Message bhi likho.');
        if ((S[ctx.from] || []).length >= 10) return ctx.reply('❌ Ek group mein 10 se zyada schedule nahi.');
        const [h, mi] = time.split(':'); const norm = `${h.padStart(2, '0')}:${mi}`;
        (S[ctx.from] || (S[ctx.from] = [])).push({ time: norm, text: text.slice(0, 500) }); save();
        return ctx.reply(`✅ Roz *${norm}* (Pakistan time) par bheja jayega.`);
    }
    return ctx.reply('🗓️ *.schedule add HH:MM text*\n*.schedule list*\n*.schedule del <number>*');
});

setInterval(async () => {
    try {
        const now = karachi();
        for (const [gid, rows] of Object.entries(S)) {
            const conn = CONNS.get(gid); if (!conn) continue;
            for (const r of rows) {
                const key = `${gid}|${r.time}|${now.date}`;
                if (r.time === now.hm && !SENT.has(key)) {
                    SENT.add(key); if (SENT.size > 2000) SENT.clear();
                    await conn.sendMessage(gid, { text: r.text }).catch(() => {});
                }
            }
        }
    } catch (_) {}
}, 30000).unref();
