// RIZO STATUS-MENTION GUARD — admin ON karega to group mein members ke "status mention"
// (jis mein sab ko tag kiya jata hai) wale messages delete honge. Admins ke messages nahi chhoote.
//   .statusmention on | off | status
//   .statusmention kick on | kick off   (status-mention karne wala group se nikal bhi diya jayega)
const fs = require('fs');
const path = require('path');
const { cmd } = require('../arslan');

const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'db');
try { fs.mkdirSync(DATA, { recursive: true }); } catch (_) {}
const FILE = path.join(DATA, 'statusmention.json');
let ON = {};
let KICK = {};
try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); ON = d.on || {}; KICK = d.kick || {}; } catch (_) {}
let t;
const save = () => { clearTimeout(t); t = setTimeout(() => { try { fs.writeFileSync(FILE, JSON.stringify({ on: ON, kick: KICK })); } catch (_) {} }, 300); if (t.unref) t.unref(); };

// true if this message is a group status-mention (WhatsApp wraps it in a groupStatus*Message type)
const isStatusMention = (message) => {
    if (!message) return false;
    return Object.keys(message).some(k => /groupstatus/i.test(k) && /mention/i.test(k));
};

cmd({ pattern: 'statusmention', category: 'group', react: '🛡️', desc: 'Status-mention messages auto-delete (sirf admin ON/OFF karega)', use: '.statusmention on | off | status', filename: __filename },
async (conn, mek, m, ctx) => {
    if (!ctx.isGroup) return ctx.reply('❌ Ye command sirf group mein chalti hai.');
    if (!ctx.isAdmins && !ctx.isOwner) return ctx.reply('⛔ Sirf group admin ye setting badal sakta hai.');
    const v = (ctx.q || '').trim().toLowerCase();
    if (v === 'on') {
        if (!ctx.isBotAdmins) return ctx.reply('❌ Pehle bot ko group admin banao, warna delete nahi kar sakega.');
        ON[ctx.from] = true; save();
        return ctx.reply('✅ Status-mention guard ON. Members ke status-mention messages delete honge.');
    }
    if (v === 'kick on') {
        if (!ctx.isBotAdmins) return ctx.reply('❌ Pehle bot ko group admin banao.');
        ON[ctx.from] = true; KICK[ctx.from] = true; save();
        return ctx.reply('✅ Status-mention guard ON + kick. Status mein sab ko tag karne wala group se nikal diya jayega.');
    }
    if (v === 'kick off') { delete KICK[ctx.from]; save(); return ctx.reply('✅ Kick band (delete chalta rahega).'); }
    if (v === 'off') { delete ON[ctx.from]; delete KICK[ctx.from]; save(); return ctx.reply('✅ Status-mention guard OFF.'); }
    return ctx.reply(`🛡️ Status-mention guard abhi: *${ON[ctx.from] ? 'ON' : 'OFF'}*\n*.statusmention on* | *.statusmention off*`);
});

cmd({ on: 'body', allowUnprefixedInGroups: true, dontAddCommandList: true, filename: __filename },
async (conn, mek, m, ctx) => {
    if (!ctx.isGroup || !ON[ctx.from]) return;
    if (mek.key && mek.key.fromMe) return;
    if (ctx.isAdmins || ctx.isOwner || !ctx.isBotAdmins) return;
    if (!isStatusMention(mek.message)) return;
    await conn.sendMessage(ctx.from, { delete: mek.key }).catch(() => {});
    if (KICK[ctx.from] && mek.key.participant) {
        await conn.groupParticipantsUpdate(ctx.from, [mek.key.participant], 'remove').catch(() => {});
    }
});
