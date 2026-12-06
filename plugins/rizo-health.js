// RIZO HEALTH — owner ke liye bot ki halat: uptime, memory, connected sessions, instance.
//   .rizohealth
const os = require('os');
const { cmd } = require('../arslan');
const fmt = (s) => { s = Math.floor(s); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return `${d ? d + 'd ' : ''}${h}h ${m}m`; };
cmd({ pattern: 'rizohealth', category: 'owner', react: '🩺', desc: 'Bot ki health (owner)', use: '.rizohealth', filename: __filename },
async (conn, mek, m, ctx) => {
    if (!(ctx.isOwner || ctx.isCreator || ctx.isMe)) return;
    const mem = process.memoryUsage();
    const mb = (n) => (n / 1048576).toFixed(0) + ' MB';
    const socks = global.activeSockets ? [...global.activeSockets.values()].filter(s => s && s.user).length : 0;
    const load = os.loadavg()[0].toFixed(2);
    await ctx.reply(`🩺 *RIZO HEALTH*\n\n⏱️ Uptime: *${fmt(process.uptime())}*\n🧠 Memory (RSS): *${mb(mem.rss)}* · Heap: *${mb(mem.heapUsed)}*\n💻 Load (1m): *${load}* · CPU: *${os.cpus().length}*\n📱 Connected sessions: *${socks}*\n🟢 Node: *${process.version}*`);
});
