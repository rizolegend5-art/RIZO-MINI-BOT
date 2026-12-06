// MY ACCOUNT — user apne WhatsApp number + PIN se apni bot settings dekh/badal sakta hai.
// PIN pairing ke waqt set hota hai (sirf jo pair kar raha hai wahi PIN banata hai).
// Firebase ki zaroorat nahi: data bot ke apne DATA_DIR mein hai.
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'db');
try { fs.mkdirSync(DATA, { recursive: true }); } catch (_) {}
const FILE = path.join(DATA, 'my-accounts.json');
let DB = {}; try { DB = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) {}
let t; const save = () => { clearTimeout(t); t = setTimeout(() => { try { fs.writeFileSync(FILE, JSON.stringify(DB)); } catch (_) {} }, 200); if (t.unref) t.unref(); };
const FAILS = new Map();                     // number -> [timestamps of failed tries]
const WINDOW = 15 * 60 * 1000, MAX_FAILS = 5;
const clean = (n) => String(n || '').replace(/\D/g, '');

const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
const validPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));

function setPinIfNew(number, pin) {
    const n = clean(number);
    if (!validPin(pin)) return { ok: false, error: 'PIN 4 se 8 digits ka ho' };
    if (DB[n]) return { ok: true, existing: true };           // already has a PIN: caller must verify it
    const salt = crypto.randomBytes(16).toString('hex');
    DB[n] = { salt, hash: hashPin(pin, salt), settings: {}, created: Date.now() };
    save();
    return { ok: true, created: true };
}
function locked(n) {
    const arr = (FAILS.get(n) || []).filter(x => Date.now() - x < WINDOW);
    FAILS.set(n, arr);
    return arr.length >= MAX_FAILS;
}
function verify(number, pin) {
    const n = clean(number);
    if (!DB[n]) return { ok: false, error: 'Ye number abhi register nahi hua (pehle pair karein aur PIN banayein).' };
    if (locked(n)) return { ok: false, error: 'Bohat zyada ghalat koshishein. 15 minute baad dobara try karein.' };
    const h = hashPin(pin, DB[n].salt);
    const good = crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(DB[n].hash, 'hex'));
    if (!good) { FAILS.set(n, [...(FAILS.get(n) || []), Date.now()]); return { ok: false, error: 'Galat PIN.' }; }
    FAILS.delete(n);
    return { ok: true };
}

// only these keys can be changed by the user (safe, display-level settings)
const ALLOWED = { BOT_NAME: 40, BOT_FOOTER: 80 };
function getSettings(number) { return (DB[clean(number)] || {}).settings || {}; }
function saveSettings(number, incoming) {
    const n = clean(number); if (!DB[n]) return { ok: false, error: 'Account nahi mila.' };
    const next = { ...(DB[n].settings || {}) };
    for (const [k, max] of Object.entries(ALLOWED)) {
        if (incoming && typeof incoming[k] === 'string') next[k] = incoming[k].trim().slice(0, max);
    }
    DB[n].settings = next; save();
    return { ok: true, settings: next };
}

module.exports = { setPinIfNew, verify, getSettings, saveSettings, validPin, clean, ALLOWED };
