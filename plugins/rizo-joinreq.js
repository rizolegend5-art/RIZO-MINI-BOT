// RIZO JOIN REQUESTS — group ke pending join requests dekho aur admin approve/reject kare.
//   .joinreqs                 pending list
//   .joinreqs approve all     sab approve
//   .joinreqs reject all      sab reject
// Note: ye Baileys ke groupRequestParticipantsList/Update functions par chalta hai.
// Agar aap ka Baileys version ye functions nahi deta to bot saaf message dega.
const { cmd } = require('../arslan');
const num = (j) => String(j || '').split('@')[0].split(':')[0];

cmd({ pattern: 'joinreqs', category: 'group', react: '📥', desc: 'Pending join requests dekho / approve / reject (admin)', use: '.joinreqs approve all', filename: __filename },
async (conn, mek, m, ctx) => {
    if (!ctx.isGroup) return ctx.reply('❌ Sirf group mein.');
    if (!ctx.isAdmins && !ctx.isOwner) return ctx.reply('⛔ Sirf group admin.');
    if (!ctx.isBotAdmins) return ctx.reply('❌ Bot ko pehle group admin banao.');
    if (typeof conn.groupRequestParticipantsList !== 'function') return ctx.reply('❌ Is Baileys version mein join-request functions nahi hain.');
    let list = [];
    try { list = await conn.groupRequestParticipantsList(ctx.from); } catch (e) { return ctx.reply('❌ Join requests nahi mili: ' + (e.message || e)); }
    list = (list || []).map(x => x.jid || x.id).filter(Boolean);
    const [sub, what] = (ctx.q || '').trim().toLowerCase().split(/\s+/);
    if (!sub) {
        if (!list.length) return ctx.reply('📥 Koi pending join request nahi.');
        return ctx.reply(`📥 *PENDING (${list.length})*\n\n${list.slice(0, 30).map((j, i) => `${i + 1}. +${num(j)}`).join('\n')}\n\nApprove: *.joinreqs approve all*\nReject: *.joinreqs reject all*`);
    }
    if ((sub === 'approve' || sub === 'reject') && what === 'all') {
        if (!list.length) return ctx.reply('📥 Koi pending nahi.');
        try {
            await conn.groupRequestParticipantsUpdate(ctx.from, list, sub);
            return ctx.reply(`✅ ${list.length} request ${sub === 'approve' ? 'approve' : 'reject'} ho gayi.`);
        } catch (e) { return ctx.reply('❌ ' + (e.message || e)); }
    }
    return ctx.reply('📥 *.joinreqs*  |  *.joinreqs approve all*  |  *.joinreqs reject all*');
});
