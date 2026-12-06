// RIZO COMMAND LOG — group mein kaun si command kitni dafa chali (sirf command ka naam aur count).
// Message ka content kabhi save nahi hota. Admin dekh sakta hai: .cmdlog
const fs = require('fs'); const path = require('path');
const { cmd } = require('../arslan');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'db');
try { fs.mkdirSync(DATA, { recursive: true }); } catch (_) {}
const FILE = path.join(DATA, 'cmdlog.json');
let LOG = {}; try { LOG = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) {}
let t; const save = () => { clearTimeout(t); t = setTimeout(() => { try { fs.writeFileSync(FILE, JSON.stringify(LOG)); } catch (_) {} }, 800); if (t.unref) t.unref(); };

cmd({ on: 'body', allowUnprefixedInGroups: true, dontAddCommandList: true, filename: __filename },
async (conn, mek, m, ctx) => {
    if (!ctx.isGroup || !ctx.isCmd || !ctx.command) return;
    const g = LOG[ctx.from] || (LOG[ctx.from] = {});
    g[ctx.command] = (g[ctx.command] || 0) + 1;
    save();
});

cmd({ pattern: 'cmdlog', category: 'group', react: '📊', desc: 'Group mein commands ka count (admin)', use: '.cmdlog  |  .cmdlog reset', filename: __filename },
async (conn, mek, m, ctx) => {
    if (!ctx.isGroup) return ctx.reply('❌ Sirf group mein.');
    if (!ctx.isAdmins && !ctx.isOwner) return ctx.reply('⛔ Sirf group admin dekh sakta hai.');
    if ((ctx.q || '').trim().toLowerCase() === 'reset') { delete LOG[ctx.from]; save(); return ctx.reply('✅ Command log reset ho gaya.'); }
    const rows = Object.entries(LOG[ctx.from] || {}).sort((a, b) => b[1] - a[1]).slice(0, 15);
    if (!rows.length) return ctx.reply('📊 Abhi koi command record nahi hui.');
    const total = rows.reduce((a, r) => a + r[1], 0);
    await ctx.reply(`📊 *COMMAND LOG (top ${rows.length})*\n\n${rows.map(([c, n], i) => `${i + 1}. .${c} — *${n}*`).join('\n')}\n\nTotal (top): *${total}*`);
});
