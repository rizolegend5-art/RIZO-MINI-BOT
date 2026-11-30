// RIZO CLOUD PANEL — ties this bot to the Firebase dashboard (owner-panel.html)
//
//  * Har deploy khud ko Firebase mein register karta hai: instances/<INSTANCE_ID>
//      -> name, image, prefix, numbers connected, uptime, status, lastSeen (every 25s)
//  * Har 20s Firebase se config.php jaisa "remote config" padh kar laagu karta hai:
//      bot name, bot image, prefix, command renames (aliases), courses list
//    (koi bhi change owner-panel.html se karo, bot khud utha leta hai — restart nahi chahiye)
//  * .login <secret-code>  -> is chat ke liye 15 minute ka "panel session" khulta hai (owner only)
//  * .panel            -> abhi ki settings + courses dikhata hai
//  * .panelset name|image|prefix <value>      -> turant badlo (Firebase mein bhi save hota hai)
//  * .panelalias <naya_naam> <asli_command>    -> command ka naya naam rakho (e.g. .panelalias hi ping)
//  * .panelunalias <naya_naam>                 -> wapas hatao
//  * .course add <title> | <price> | <link>    -> course list mein add (owner-panel.html par bhi dikhega)
//  * .course list / .course del <number>
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { cmd, findCommand } = require('../arslan');
const config = require('../config');
const fb = require('../lib/firebase');
const bare = (j) => String(j || '').split('@')[0].split(':')[0];

const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'db');
try { fs.mkdirSync(DATA, { recursive: true }); } catch (_) {}
const idFile = path.join(DATA, 'instance-id.txt');
let INSTANCE_ID;
try { INSTANCE_ID = fs.readFileSync(idFile, 'utf8').trim(); } catch (_) {}
if (!INSTANCE_ID) { INSTANCE_ID = 'rizo-' + crypto.randomBytes(5).toString('hex'); try { fs.writeFileSync(idFile, INSTANCE_ID); } catch (_) {} }
global.__cloudInstanceId = INSTANCE_ID;

const SESSIONS = new Map();           // chat -> expiry ts (panel unlocked)
global.__cloudAliasMap = global.__cloudAliasMap || {};     // alias -> real command (patched into main.js dispatch)
let COURSES = [];
let BRAND = { name: config.BOT_NAME, image: config.IMAGE_PATH, banner: '', bannerColor: '#ff6fa3' };
let started = Date.now();
let lastConnCount = () => 0;          // set by setConnCounter()
const setConnCounter = (fn) => { lastConnCount = fn; };

// ------------------------------------------------------------------ apply remote config locally
function applyRemote(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    if (cfg.name) { config.BOT_NAME = cfg.name; BRAND.name = cfg.name; }
    if (cfg.image) { config.BOT_IMAGE = cfg.image; config.IMAGE_PATH = cfg.image; BRAND.image = cfg.image; }
    if (cfg.prefix) config.PREFIX = cfg.prefix;
    if (cfg.aliases && typeof cfg.aliases === 'object') global.__cloudAliasMap = cfg.aliases;
    if (Array.isArray(cfg.courses)) COURSES = cfg.courses;
    BRAND.banner = typeof cfg.banner === 'string' ? cfg.banner : BRAND.banner;
    BRAND.bannerColor = cfg.bannerColor || BRAND.bannerColor;
    if (cfg.restartRequested) {
        fb.update(`instances/${INSTANCE_ID}/config`, { restartRequested: false }).catch(() => {});
        console.log('[cloud-panel] Restart requested from owner panel — exiting (host should auto-restart).');
        setTimeout(() => process.exit(0), 800);
    }
}
function getBrand() { return BRAND; }

// ------------------------------------------------------------------ register + heartbeat (every 25s)
// Status-only roster of connected numbers. Deliberately NO message content, NO chats, NO contact names:
// just a masked id (last 4 digits), when it connected, which server, and whether a custom bot name is set.
const CONNECTED_SINCE = new Map();
const maskedKey = (num) => 'n' + String(num).slice(-4) + '_' + require('crypto').createHash('sha1').update(String(num)).digest('hex').slice(0, 6);
function rosterSnapshot() {
    const out = {};
    const socks = global.activeSockets;
    if (!socks) return out;
    for (const [num, sock] of socks.entries()) {
        if (!sock || !sock.user) continue;
        if (!CONNECTED_SINCE.has(num)) CONNECTED_SINCE.set(num, Date.now());
        const masked = '••••' + String(num).slice(-4);
        out[maskedKey(num)] = {
            masked,
            since: CONNECTED_SINCE.get(num),
            online: true,
            server: process.env.SERVER_ID || '1',
            hasCustomName: false   // set below from the per-number config (flag only, never the name)
        };
    }
    for (const k of Array.from(CONNECTED_SINCE.keys())) if (!socks.has(k)) CONNECTED_SINCE.delete(k);
    return out;
}

// Command catalog for the panel's "Command Names" editor: names + categories only (no code, no content).
let CATALOG_SENT_AT = 0;
async function publishCommandCatalog() {
    if (Date.now() - CATALOG_SENT_AT < 5 * 60 * 1000) return;
    try {
        const { commands } = require('../arslan');
        const seen = new Set();
        const list = [];
        for (const c of commands) {
            if (!c || !c.pattern || c.dontAddCommandList || c.on) continue;
            if (seen.has(c.pattern)) continue;
            seen.add(c.pattern);
            list.push({ name: String(c.pattern).toLowerCase(), category: String(c.category || '') });
        }
        list.sort((a, b) => a.name.localeCompare(b.name));
        await fb.set(`instances/${INSTANCE_ID}/commandCatalog`, list);
        CATALOG_SENT_AT = Date.now();
    } catch (e) { console.log('[cloud-panel] catalog publish failed:', e.message); }
}

async function heartbeat() {
    try {
        const roster = rosterSnapshot();
        publishCommandCatalog();
        // flag only: did this number ever set a custom name via .setbotname? (the name itself stays private)
        try {
            const { getUserConfigFromMongoDB } = require('../lib/database');
            for (const [key] of Object.entries(roster)) {
                const real = Array.from(global.activeSockets.keys()).find(n => maskedKey(n) === key);
                const uc = real ? await getUserConfigFromMongoDB(real).catch(() => ({})) : {};
                roster[key].hasCustomName = Boolean(uc && uc.BOT_NAME);
            }
        } catch (_) {}
        await fb.set(`instances/${INSTANCE_ID}/roster`, roster);
        await fb.update(`instances/${INSTANCE_ID}`, {
            name: config.BOT_NAME || 'RIZO-MD',
            image: config.BOT_IMAGE || config.IMAGE_PATH || '',
            prefix: config.PREFIX || '.',
            owner: config.OWNER_NUMBER || '',
            server: process.env.SERVER_ID || '1',
            url: process.env.SITE_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ''),
            numbers: lastConnCount(),
            uptimeSec: Math.floor((Date.now() - started) / 1000),
            status: 'online',
            lastSeen: Date.now()
        });
    } catch (_) {}
}
// ------------------------------------------------------------------ remote command runner
// Lets the owner panel "run" a bot command without opening WhatsApp (instead of 600+ dedicated
// buttons, one generic box: type the command text, click Run). Executed against the owner's own
// first connected number, in their "Message yourself" chat — so results show up there, same as
// if the owner had typed it themselves.
//
// SECURITY: instances/* is writable by anyone who has the Firebase URL (see CLOUD_PANEL.md), and
// this queue can make the bot DO things, not just read status — a bigger risk than editing a name.
// So every queued command must carry the SAME password hash the owner panel's login already uses;
// anything without a matching hash is ignored and logged, never executed.
let lastPassHash = null;
async function getPassHash() {
    if (lastPassHash === null) lastPassHash = (await fb.get('panelAuth/passHash')) || '';
    return lastPassHash;
}
function pickOwnerSocket() {
    const socks = global.activeSockets;
    if (!socks) return null;
    for (const sock of socks.values()) if (sock && sock.user && sock.user.id) return sock;
    return null;
}
async function runRemoteCommands() {
    try {
        const queue = await fb.get(`instances/${INSTANCE_ID}/commandQueue`);
        if (!queue) return;
        const entries = Object.entries(queue);
        if (!entries.length) return;
        const goodHash = await getPassHash();
        const sock = pickOwnerSocket();
        const me = sock ? bare(sock.user.id) : null;
        const chat = me ? `${me}@s.whatsapp.net` : null;

        for (const [qid, item] of entries) {
            const log = (status, extra = {}) => fb.set(`instances/${INSTANCE_ID}/commandLog/${qid}`, { command: item.command, status, at: Date.now(), ...extra });
            await fb.remove(`instances/${INSTANCE_ID}/commandQueue/${qid}`);   // always consume, even if we end up rejecting it

            if (!goodHash || !item.passHash || item.passHash !== goodHash) { await log('rejected: password mismatch'); continue; }
            if (!sock || !chat) { await log('failed: koi bhi WhatsApp number abhi connected nahi hai'); continue; }

            let raw = String(item.command || '').trim();
            // optional "@@<group-jid>" tail: run the command inside that group (must be a real @g.us jid)
            let groupJid = null;
            const gm = /\s*@@(\S+@g\.us)\s*$/.exec(raw);
            if (gm) { groupJid = gm[1]; raw = raw.slice(0, gm.index).trim(); }
            const pattern = (raw.split(/\s+/)[0] || '').toLowerCase();
            const q = raw.slice(pattern.length).trim();
            const cmdDef = findCommand(pattern);
            if (!cmdDef) { await log(`failed: ".${pattern}" naam ka koi command nahi mila`); continue; }

            // group commands: run in that group, and ONLY if the bot is an admin there
            let target = chat, isGroup = false, participants = [], groupName = '', botIsAdmin = false;
            if (groupJid) {
                try {
                    const meta = await sock.groupMetadata(groupJid);
                    participants = meta.participants || [];
                    groupName = meta.subject || '';
                    const myIds = [sock.user.id, sock.user.lid].filter(Boolean).map(bare);
                    botIsAdmin = participants.some(p => p.admin && [p.id, p.lid, p.jid, p.phoneNumber].some(x => x && myIds.includes(bare(x))));
                } catch (e) { await log('failed: group info nahi mili (bot group mein hai?)'); continue; }
                if (!botIsAdmin) { await log('failed: bot is group mein admin nahi hai'); continue; }
                target = groupJid; isGroup = true;
            }
            const fakeMek = { key: { remoteJid: target, fromMe: true, id: 'RZCMD' + qid } };
            const fakeM = { quoted: null, msg: {}, text: q };
            const fakeCtx = {
                from: target, sender: chat, senderNumber: me, isGroup,
                isOwner: true, isCreator: true, isMe: true, isAdmins: true, isBotAdmins: botIsAdmin,
                q, body: raw, command: pattern, isCmd: true,
                participants, groupMetadata: isGroup ? { subject: groupName, participants } : null, groupName,
                reply: (text) => sock.sendMessage(target, { text: String(text) })
            };
            try {
                await cmdDef.function(sock, fakeMek, fakeM, fakeCtx);
                await log('sent');
            } catch (e) {
                await log('failed: ' + (e.message || e));
            }
        }
    } catch (e) { console.log('[cloud-panel] runRemoteCommands error:', e.message); }
}
const cmdTimer = setInterval(runRemoteCommands, 6000); if (cmdTimer.unref) cmdTimer.unref();

async function pullRemote() {
    const cfg = await fb.get(`instances/${INSTANCE_ID}/config`);
    if (cfg) applyRemote(cfg);
    const c = await fb.get(`instances/${INSTANCE_ID}/courses`);
    if (Array.isArray(c)) COURSES = c; else if (c && typeof c === 'object') COURSES = Object.values(c);
    const al = await fb.get(`instances/${INSTANCE_ID}/config/aliases`);
    if (al && typeof al === 'object') global.__cloudAliasMap = al;
}
const hbTimer = setInterval(heartbeat, 25000); if (hbTimer.unref) hbTimer.unref();
const pullTimer = setInterval(pullRemote, 20000); if (pullTimer.unref) pullTimer.unref();
heartbeat(); pullRemote();
process.on('exit', () => { fb.update(`instances/${INSTANCE_ID}`, { status: 'offline', lastSeen: Date.now() }).catch(() => {}); });

async function saveCourses() { await fb.set(`instances/${INSTANCE_ID}/courses`, COURSES); }
async function saveField(key, value) { await fb.update(`instances/${INSTANCE_ID}/config`, { [key]: value }); }
async function saveAliases() { await fb.set(`instances/${INSTANCE_ID}/config/aliases`, global.__cloudAliasMap); }

const unlocked = (ctx) => (ctx.isOwner || ctx.isCreator || ctx.isMe) && (SESSIONS.get(ctx.from) || 0) > Date.now();
const needPanel = (ctx) => { if (!unlocked(ctx)) { ctx.reply('🔒 Pehle *.login <secret-code>* se panel kholo.'); return true; } return false; };

// ------------------------------------------------------------------ .login
cmd({ pattern: 'login', category: 'owner', react: '🔐', desc: 'Cloud Panel kholo (secret code se)', use: '.login mycode123', filename: __filename },
async (conn, mek, m, ctx) => {
    const owner = ctx.isOwner || ctx.isCreator || ctx.isMe;
    if (!owner) return;                                             // non-owner: silently ignore (no hint that this exists)
    const code = (ctx.q || '').trim();
    const real = process.env.PANEL_SECRET || config.PANEL_SECRET;
    if (!real) return ctx.reply('⚠️ Panel secret set nahi hai.\nRailway Variables mein *PANEL_SECRET* daal kar redeploy karein.');
    if (!code) return ctx.reply('🔐 Misal: *.login mycode123*');
    if (code !== real) return ctx.reply('❌ Galat code.');
    SESSIONS.set(ctx.from, Date.now() + 15 * 60000);
    await ctx.reply(`🔓 *Cloud Panel khul gaya* (15 minute)\n\n🆔 Instance ID: *${INSTANCE_ID}*\n(Yeh ID owner-panel.html mein bhi dikhega)\n\n📋 *.panel* — settings dekho\n⚙️ *.panelset name|image|prefix <value>*\n🏷️ *.panelalias <naya> <asli>*\n📚 *.course add <title> | <price> | <link>*`);
});

// ------------------------------------------------------------------ .panel
cmd({ pattern: 'panel', category: 'owner', react: '🧩', desc: 'Cloud Panel ki settings dekho', use: '.panel', filename: __filename },
async (conn, mek, m, ctx) => {
    if (needPanel(ctx)) return;
    const al = Object.entries(global.__cloudAliasMap);
    await ctx.reply(`🧩 *CLOUD PANEL*\n🆔 ${INSTANCE_ID}\n\n👤 Name: *${config.BOT_NAME}*\n🖼️ Image: ${config.BOT_IMAGE || '(default)'}\n⌨️ Prefix: *${config.PREFIX}*\n👥 Numbers: *${lastConnCount()}*\n\n🏷️ Aliases (${al.length}):\n${al.length ? al.map(([a, r]) => `  *${a}* ➜ ${r}`).join('\n') : '  (koi nahi)'}\n\n📚 Courses (${COURSES.length}):\n${COURSES.length ? COURSES.map((c, i) => `  ${i + 1}. ${c.title} — ${c.price || 'free'}`).join('\n') : '  (koi nahi)'}\n\n🌐 Sab kuch *owner-panel.html* se bhi badal sakte ho (live sync).`);
});

// ------------------------------------------------------------------ .panelset
cmd({ pattern: 'panelset', category: 'owner', react: '⚙️', desc: 'Name/image/prefix turant badlo', use: '.panelset name RIZO PRO', filename: __filename },
async (conn, mek, m, ctx) => {
    if (needPanel(ctx)) return;
    const sp = (ctx.q || '').trim().indexOf(' ');
    const key = sp === -1 ? (ctx.q || '').trim().toLowerCase() : ctx.q.slice(0, sp).toLowerCase();
    const value = sp === -1 ? '' : ctx.q.slice(sp + 1).trim();
    if (!['name', 'image', 'prefix'].includes(key) || !value) return ctx.reply('⚙️ Misal:\n*.panelset name RIZO PRO*\n*.panelset image https://...*\n*.panelset prefix !*');
    applyRemote({ [key]: value });
    await saveField(key, value);
    await ctx.reply(`✅ *${key}* ab: *${value}*`);
});

// ------------------------------------------------------------------ .panelalias / .panelunalias
cmd({ pattern: 'panelalias', category: 'owner', react: '🏷️', desc: 'Kisi command ka naya naam rakho', use: '.panelalias hi ping', filename: __filename },
async (conn, mek, m, ctx) => {
    if (needPanel(ctx)) return;
    const [alias, real] = (ctx.q || '').trim().split(/\s+/);
    if (!alias || !real) return ctx.reply('🏷️ Misal: *.panelalias hi ping*  (ab *.hi* bhi *.ping* jaisa chalega)');
    global.__cloudAliasMap[alias.toLowerCase()] = real.toLowerCase();
    await saveAliases();
    await ctx.reply(`✅ *.${alias}* ab *.${real}* ki tarah chalega.`);
});
cmd({ pattern: 'panelunalias', category: 'owner', react: '🏷️', desc: 'Naya naam hatao', use: '.panelunalias hi', filename: __filename },
async (conn, mek, m, ctx) => {
    if (needPanel(ctx)) return;
    const alias = (ctx.q || '').trim().toLowerCase();
    if (!alias || !global.__cloudAliasMap[alias]) return ctx.reply('🏷️ Yeh naam mojood nahi.');
    delete global.__cloudAliasMap[alias];
    await saveAliases();
    await ctx.reply(`✅ *.${alias}* hata diya.`);
});

// ------------------------------------------------------------------ .course
cmd({ pattern: 'course', category: 'owner', react: '📚', desc: 'Courses list manage karo', use: '.course add Title | 500 | https://link  |  .course list  |  .course del 1', filename: __filename },
async (conn, mek, m, ctx) => {
    if (needPanel(ctx)) return;
    const [sub, ...rest] = (ctx.q || '').trim().split(/\s+/);
    const restText = (ctx.q || '').trim().slice(sub ? sub.length : 0).trim();
    if (sub === 'add') {
        const [title, price, link] = restText.split('|').map(x => (x || '').trim());
        if (!title) return ctx.reply('📚 Misal: *.course add Web Dev Course | 1500 | https://link*');
        COURSES.push({ title, price: price || '', link: link || '', addedAt: Date.now() });
        await saveCourses();
        return ctx.reply(`✅ Course add ho gaya. Total: *${COURSES.length}*`);
    }
    if (sub === 'del') {
        const i = parseInt(rest[0], 10) - 1;
        if (!(i >= 0 && i < COURSES.length)) return ctx.reply('📚 Sahi number likho: *.course list* dekh kar.');
        const removed = COURSES.splice(i, 1)[0];
        await saveCourses();
        return ctx.reply(`✅ Hata diya: *${removed.title}*`);
    }
    if (!COURSES.length) return ctx.reply('📚 Abhi koi course nahi. *.course add Title | Price | Link*');
    await ctx.reply(`📚 *COURSES*\n\n${COURSES.map((c, i) => `${i + 1}. *${c.title}*\n   💰 ${c.price || 'Free'}\n   🔗 ${c.link || '-'}`).join('\n\n')}`);
});

module.exports = { setConnCounter, applyRemote, getBrand, INSTANCE_ID, heartbeatNow: heartbeat };
