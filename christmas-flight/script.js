const SUPABASE_FN_URL = "https://zezmtvsuvmakqrdbpfsz.supabase.co/functions/v1/christmas-flight-api";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable__LbJXrxWyJwpx7qN1GTJiQ_KdioNV2m";

// Username that gets the "Розробник" badge, shown on the HUD and in leaderboard rows.
const DEVELOPER_USERNAME = "Andriy_starchik";

const tg = window.Telegram?.WebApp;
try {
  if (tg) {
    tg.ready();
    tg.expand();
    tg.onEvent?.("viewportChanged", () => resize());
  }
} catch (e) {
  console.warn("Telegram WebApp init warning:", e);
}

const tgUser = tg?.initDataUnsafe?.user || null;
const userIdKey = tgUser?.id ? String(tgUser.id) : "local";
const STORAGE_COINS_KEY = `cf_coins_${userIdKey}`;
const STORAGE_BEST_KEY = `cf_best_${userIdKey}`;
const STORAGE_PENDING_COINS_KEY = `cf_pending_coins_${userIdKey}`;
const STORAGE_SKINS_KEY = `cf_skins_${userIdKey}`;
const STORAGE_SELECTED_SKIN_KEY = `cf_selected_skin_${userIdKey}`;
const STORAGE_MAPS_KEY = `cf_maps_${userIdKey}`;
const STORAGE_SELECTED_MAP_KEY = `cf_selected_map_${userIdKey}`;

const myUsername = tgUser?.username || null;
const myTelegramId = tgUser?.id ? Number(tgUser.id) : null;
const isDeveloper = !!(myUsername && myUsername.toLowerCase() === DEVELOPER_USERNAME.toLowerCase());

/* ---------------- Реакція на провал та серію спроб ---------------- */
class FailReactionSystem {
  constructor(options = {}) {
    this.rapidWindowMs = options.rapidWindowMs ?? 60_000;
    this.rapidThreshold = options.rapidThreshold ?? 3;
    this.instantFailSeconds = options.instantFailSeconds ?? 2;
    this.nearBestDelta = options.nearBestDelta ?? 2;
    this.goodRunScore = options.goodRunScore ?? 15;

    this.failTimestamps = [];
    this.lastPhraseByCategory = new Map();

    this.phrases = {
      instantFail: [
        "Ого, це був рекорд по швидкості розігріву — навіть сніг не встиг охолонути!",
        "Схоже, кнопка стрибка вирішила перевірити реакцію першою. Спробуємо ще раз спокійніше?",
        "Новорічний спринт почався надто бадьоро — давай зробуємо дубль два."
      ],
      rapidStreak: [
        "Три спроби поспіль — це вже справжній марафон! Глибокий вдих, і наступний забіг точно піде плавніше.",
        "Кнопку перезапуску вже можна номінувати на MVP цього вечора. Ще один захід?",
        "Швидкий темп — це круто, але інколи краще зловити ритм. Погнали ще раз!"
      ],
      nearBest: [
        "Ой-ой, рекорд буквально махав рукою поруч! Ще трохи — і планка впаде.",
        "Дуже близько до найкращого результату! Такі забіги зазвичай означають, що форма вже є.",
        "Майже! Ще один чистий прохід — і буде новий особистий максимум."
      ],
      goodRun: [
        "Солідний політ! Святковий вайб тримався до останнього.",
        "Гарний темп — перешкоди довелося добряче постаратися, щоб зупинити тебе.",
        "Міцний забіг! Можна перевести подих і спробувати побити цей результат."
      ],
      general: [
        "Ну що ж, ялинка на місці, сніг іде — час для ще однієї спроби.",
        "Не той кут — не біда, траса нікуди не втекла.",
        "Маленька пауза, і знову в політ!"
      ]
    };
  }

  onFail({ score = 0, bestScore = 0, durationSec = 0, nowMs = Date.now() }) {
    this.failTimestamps = this.failTimestamps.filter(
      (ts) => nowMs - ts <= this.rapidWindowMs
    );
    this.failTimestamps.push(nowMs);

    const streakCount = this.failTimestamps.length;
    const isInstantFail = score <= 1 || durationSec <= this.instantFailSeconds;
    const isNearBest =
      bestScore > 0 && score < bestScore && bestScore - score <= this.nearBestDelta;
    const isGoodRun = score >= this.goodRunScore;

    let category = "general";
    if (isInstantFail) {
      category = "instantFail";
    } else if (streakCount >= this.rapidThreshold) {
      category = "rapidStreak";
    } else if (isNearBest) {
      category = "nearBest";
    } else if (isGoodRun) {
      category = "goodRun";
    }

    const phrase = this._pickUniquePhrase(category);
    return { category, phrase, streakCount };
  }

  resetStreak() {
    this.failTimestamps = [];
  }

  _pickUniquePhrase(category) {
    const list = this.phrases[category] || this.phrases.general;
    if (list.length === 1) return list[0];

    const lastUsed = this.lastPhraseByCategory.get(category);
    const candidates = list.filter((item) => item !== lastUsed);
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];

    this.lastPhraseByCategory.set(category, chosen);
    return chosen;
  }
}

const failReactions = new FailReactionSystem({
  rapidWindowMs: 60_000,
  rapidThreshold: 3,
  instantFailSeconds: 2,
  nearBestDelta: 2,
  goodRunScore: 15
});
let runStartPerfMs = 0;

/* ---------------- Settings (vibration, SFX volume, music volume) ---------------- */
const SETTINGS_KEY = "cf_settings";
const settings = (() => {
  const d = { haptics: true, sfx: 1, music: 0.5 };
  try { return { ...d, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") }; } catch (_) { return d; }
})();
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {} }
let settingsOpen = false;

/* ---------------- Skins (Case 1: original) ---------------- */
const SKIN_META = {
  snowman: { name: "Сніговик", file: "Snowman.png", emoji: "⛄", fallback: "#f1f5f9" },
  yevhen: { name: "Yevhen", file: "Yevhen.png", emoji: "🧑", fallback: "#60a5fa" },
  yulia: { name: "Yulia", file: "Yulia.png", emoji: "👩", fallback: "#f472b6" },
};
const SKIN_ORDER = ["snowman", "yevhen", "yulia"];
const CASE_POOL = ["yevhen", "yulia"];

/* ---------------- Skins (Case 2: new year case 2) ---------------- */
const SKIN_META2 = {
  deer:        { name: "Олень",       file: "deer1.png",        emoji: "🦌", fallback: "#b45309" },
  owl:         { name: "Сова",        file: "owl1.png",         emoji: "🦉", fallback: "#7c3aed" },
  owl2:        { name: "Сова 2",      file: "owl2.png",         emoji: "🦉", fallback: "#0ea5e9" },
  gnome:       { name: "Гном",        file: "gnome1.png",       emoji: "🧙", fallback: "#dc2626" },
  santa:       { name: "Санта",       file: "santa1.png",       emoji: "🎅", fallback: "#dc2626" },
  snowman2:    { name: "Сніговик 2",  file: "snowman2.png",     emoji: "⛄", fallback: "#e5e7eb" },
  gingerbread: { name: "Пряник",      file: "gingerbread1.png", emoji: "🍪", fallback: "#92400e" },
};
const SKIN2_ORDER = ["deer", "owl", "owl2", "gnome", "santa", "snowman2", "gingerbread"];
const CASE2_POOL = [...SKIN2_ORDER];

/* ---------------- Skins (Case 3: Hogwarts, limited-time) ---------------- */
const SKIN_META3 = {
  harry:    { name: "Гаррі Поттер",       file: "Harry.png",     emoji: "⚡", fallback: "#7c2d12", rarity: "legendary" },
  ron:      { name: "Рональд Візлі",      file: "Ron.png",       emoji: "🧡", fallback: "#b45309", rarity: "epic" },
  hermione: { name: "Герміона Ґрейнджер", file: "Hermione.png",  emoji: "📚", fallback: "#7c3aed", rarity: "epic" },
};
const SKIN3_ORDER = ["harry", "ron", "hermione"];

// Пул призів кейса "Гоґвортс": скіни за рідкістю + монетні нагороди.
// weight — відносна вага (більша вага = частіше випадає).
const CASE3_PRIZES = [
  { type: "coins", amount: 20,  weight: 26 },
  { type: "coins", amount: 50,  weight: 20 },
  { type: "coins", amount: 100, weight: 12 },
  { type: "coins", amount: 150, weight: 6 },
  { type: "skin", skin: "ron",      weight: 10 }, // epic
  { type: "skin", skin: "hermione", weight: 10 }, // epic
  { type: "skin", skin: "harry",    weight: 3 },  // legendary — рідкісний
];

const RARITY_META = {
  common:    { label: "Звичайний",    color: "#94a3b8" },
  rare:      { label: "Рідкісний",    color: "#38bdf8" },
  epic:      { label: "Епічний",      color: "#a78bfa" },
  legendary: { label: "Легендарний",  color: "#fde047" },
};

// Кейс "Гоґвортс" доступний лише до цієї дати (UTC). Має збігатися з сервером!
const CASE3_END_UTC = Date.UTC(2027, 0, 17, 0, 0, 0); // 17 січня 2027, 00:00 UTC
function case3TimeLeftMs() { return CASE3_END_UTC - Date.now(); }
function case3Expired() { return case3TimeLeftMs() <= 0; }

// Combined registry — used wherever the code needs to know about ALL skins
// from both cases (inventory, unlock validation, character rendering, etc).
const ALL_SKIN_META = { ...SKIN_META, ...SKIN_META2, ...SKIN_META3 };
const ALL_SKIN_ORDER = [...SKIN_ORDER, ...SKIN2_ORDER, ...SKIN3_ORDER];

function loadSkinsFromStorage() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_SKINS_KEY) || "[]");
    const list = Array.isArray(raw) ? raw.filter((s) => ALL_SKIN_ORDER.includes(s)) : [];
    if (!list.includes("snowman")) list.unshift("snowman");
    return [...new Set(list)];
  } catch (_) {
    return ["snowman"];
  }
}

const skinImages = {};
ALL_SKIN_ORDER.forEach((key) => {
  const img = new Image();
  const rec = { img, loaded: false };
  img.onload = () => { rec.loaded = true; };
  img.onerror = () => { rec.loaded = false; };
  img.src = ALL_SKIN_META[key].file;
  skinImages[key] = rec;
});

const mapBgImages = {};
function loadMapBgImage(key, file) {
  const img = new Image();
  const rec = { img, loaded: false };
  img.onload = () => { rec.loaded = true; };
  img.onerror = () => { rec.loaded = false; };
  img.src = file;
  mapBgImages[key] = rec;
}
loadMapBgImage("hogwarts", "Harry_Potter_background.jpeg");


/* ---------------- Maps ---------------- */
const MAP_META = {
  forest: {
    name: "Зимовий ліс",
    emoji: "🌲",
    desc: "Стартова локація: засніжений ліс і новорічна ніч",
    price: 0,
    sky: ["#050b1c", "#0d1f47", "#183366"],
    moon: "#fef08a",
    groundTop: "#e2e8f0",
    groundBody: "#1e3a6e",
    decoColorFar: "#17325f",
    decoColorNear: "#0c2046",
    pipeBody: "#f8fafc",
    pipeStripe: "#ef4444",
    pipeCap: "#16a34a",
    fogColor: "4, 9, 24",
    decoType: "trees",
  },
  city: {
    name: "Зимове місто",
    emoji: "🏙️",
    desc: "Нічне святкове місто: хмарочоси з гірляндами замість лісу",
    price: 150,
    sky: ["#120a28", "#2a1050", "#4a1a63"],
    moon: "#ff8bd1",
    groundTop: "#2a2340",
    groundBody: "#1a1230",
    decoColorFar: "#2d1f54",
    decoColorNear: "#190f38",
    pipeBody: "#dff3ff",
    pipeStripe: "#38bdf8",
    pipeCap: "#a855f7",
    fogColor: "18, 8, 32",
    decoType: "buildings",
  },
  fair: {
    name: "Різдвяний ярмарок",
    emoji: "🎪",
    desc: "Теплі ліхтарики, святкові ятки та вогні ярмарку серед снігу",
    price: 250,
    sky: ["#1b0b18", "#471429", "#7c2235"],
    moon: "#fde68a",
    groundTop: "#fff1e6",
    groundBody: "#4a1626",
    decoColorFar: "#6b1d32",
    decoColorNear: "#3c101d",
    pipeBody: "#fff7ed",
    pipeStripe: "#f59e0b",
    pipeCap: "#dc2626",
    fogColor: "28, 10, 22",
    decoType: "fair",
  },
  icecave: {
    name: "Крижана печера",
    emoji: "❄️",
    desc: "Містична печера з кристалами, північним сяйвом і крижаними бурульками",
    price: 300,
    sky: ["#0a1030", "#141a45", "#1f2d5c"],
    moon: "#dbeafe",
    groundTop: "#cfe8f7",
    groundBody: "#13244a",
    decoColorFar: "#2a3f74",
    decoColorNear: "#16275a",
    pipeBody: "#0f3b4a",
    pipeStripe: "#2dd4bf",
    pipeCap: "#5eead4",
    fogColor: "10, 16, 48",
    decoType: "crystals",
  },


  hogwarts: {
    name: "Гоґвортс",
    emoji: "🏰",
    desc: "Нічний замок над озером, під місяцем і літаючими свічками",
    price: 350,
    sky: ["#0b0f24", "#171a36", "#232a4d"],
    moon: "#f1ead2",
    groundTop: "#1a2235",
    groundBody: "#0c1020",
    decoColorFar: "#141a2e",
    decoColorNear: "#0a0e1a",
    pipeBody: "#3a2a1a",
    pipeStripe: "#c9a24b",
    pipeCap: "#e8c766",
    fogColor: "8, 10, 20",
    decoType: "image",
    bgImageKey: "hogwarts",
  },
};
const MAP_ORDER = ["forest", "city", "fair", "icecave", "hogwarts"];

function parseListField(raw, allowed, fallbackItem) {
  let list = raw;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch (_) { list = []; }
  }
  const cleaned = Array.isArray(list)
    ? list.map((v) => String(v)).filter((v) => allowed.includes(v))
    : [];
  if (!cleaned.includes(fallbackItem)) cleaned.unshift(fallbackItem);
  return [...new Set(cleaned)];
}

function loadMapsFromStorage() {
  try {
    return parseListField(localStorage.getItem(STORAGE_MAPS_KEY) || "[]", MAP_ORDER, "forest");
  } catch (_) {
    return ["forest"];
  }
}

const playerState = {
  coins: Number(localStorage.getItem(STORAGE_COINS_KEY) || 0),
  bestScore: Number(localStorage.getItem(STORAGE_BEST_KEY) || 0),
  xp: Number(localStorage.getItem(`cf_xp_${userIdKey}`) || 0),
  level: Number(localStorage.getItem(`cf_level_${userIdKey}`) || 1),
  pendingCoins: Number(localStorage.getItem(STORAGE_PENDING_COINS_KEY) || 0),
  pendingRunScore: Number(localStorage.getItem("cf_pending_run_" + userIdKey) || 0),
  firstName: tgUser?.first_name || "Гравець",
  username: myUsername,
  unlockedSkins: loadSkinsFromStorage(),
  selectedSkin: localStorage.getItem(STORAGE_SELECTED_SKIN_KEY) || "snowman",
  unlockedMaps: loadMapsFromStorage(),
  selectedMap: localStorage.getItem(STORAGE_SELECTED_MAP_KEY) || "forest",
  leadersCoins: [],
  leadersScore: [],
  myRankCoins: null,
  myRankScore: null,
};
if (!playerState.unlockedSkins.includes(playerState.selectedSkin)) {
  playerState.selectedSkin = "snowman";
}
if (!MAP_ORDER.includes(playerState.selectedMap)) {
  playerState.selectedMap = "forest";
}
if (!playerState.unlockedMaps.includes(playerState.selectedMap)) {
  playerState.unlockedMaps = [...new Set([...playerState.unlockedMaps, playerState.selectedMap])];
}

function currentMap() {
  return MAP_META[playerState.selectedMap] || MAP_META.forest;
}
function levelForXp(xp) {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 80)) + 1;
}
function xpForLevel(level) {
  return Math.pow(level - 1, 2) * 80;
}
function renderLevelBox() {
  if (!elLevelBox) return;
  const xp = playerState.xp || 0;
  const level = playerState.level || levelForXp(xp);
  const curFloor = xpForLevel(level);
  const nextFloor = xpForLevel(level + 1);
  const span = Math.max(1, nextFloor - curFloor);
  const progress = Math.max(0, Math.min(1, (xp - curFloor) / span));
  elLevelBox.innerHTML = `<div class="level-card">
    <div class="level-card-top">
      <span class="level-card-title">⭐ Рівень ${level}</span>
      <span class="level-card-xp">${xp - curFloor} / ${span} XP</span>
    </div>
    <div class="level-bar"><i style="width:${progress * 100}%"></i></div>
  </div>`;
}
async function addXp(reason, value) {
  nextPlayerPatchToken();
  if (!tg?.initData) return;
  try {
    const res = await callFlightApi({ action: "add_xp", reason, value });
    if (res?.player) {
      playerState.xp = res.player.xp ?? playerState.xp;
      playerState.level = res.player.level ?? playerState.level;
      persistLocal();
      updateUI();
      renderLevelBox();
    }
  } catch (err) {
    console.error("add_xp failed:", err);
  }
}

const elPlayerName = document.getElementById("player-name");
const elHudDevBadge = document.getElementById("hud-dev-badge");
const elTotalCoins = document.getElementById("total-coins");
const elLiveScore = document.getElementById("live-score");
const elMultiplierPill = document.getElementById("multiplier-pill");
const elMusicToggleBtn = document.getElementById("music-toggle-btn");
const elShieldPill = document.getElementById("shield-pill");
const elStartCoins = document.getElementById("start-coins");
const elStartBest = document.getElementById("start-best");
const elStartStatus = document.getElementById("start-status");
const elSaveMsg = document.getElementById("save-msg");
const elFailReactionText = document.getElementById("fail-reaction-text");
const elEndScore = document.getElementById("end-score");
const elEndRunCoins = document.getElementById("end-run-coins");
const elEndTotalCoins = document.getElementById("end-total-coins");
const elEndBest = document.getElementById("end-best");
const elRecordBadge = document.getElementById("record-badge");
const elLeadersList = document.getElementById("leaders-list");
const elInventoryGrid = document.getElementById("inventory-grid");
const elOpenCaseBtn = document.getElementById("open-case-btn");
const elCaseStatus = document.getElementById("case-status");
const elCaseRouletteWrap = document.getElementById("case-roulette-wrap");
const elCaseRouletteTrack = document.getElementById("case-roulette-track");
const elOpenCase2Btn = document.getElementById("open-case2-btn");
const elCase2Status = document.getElementById("case2-status");
const elCase2RouletteWrap = document.getElementById("case2-roulette-wrap");
const elCase2RouletteTrack = document.getElementById("case2-roulette-track");
const elMapGrid = document.getElementById("map-grid");
const elHudLevel = document.getElementById("hud-level");
const elLevelBox = document.getElementById("level-box");
const elShopTotalCoins = document.getElementById("shop-total-coins");

let state = "start"; // start | countdown | playing | gameover
let score = 0;
let runCoins = 0;

function persistLocal() {
  try {
    localStorage.setItem(STORAGE_COINS_KEY, String(playerState.coins));
    localStorage.setItem(STORAGE_BEST_KEY, String(playerState.bestScore));
    localStorage.setItem(STORAGE_PENDING_COINS_KEY, String(playerState.pendingCoins));
    localStorage.setItem("cf_pending_run_" + userIdKey, String(playerState.pendingRunScore));
    localStorage.setItem(STORAGE_SKINS_KEY, JSON.stringify(playerState.unlockedSkins));
    localStorage.setItem(STORAGE_SELECTED_SKIN_KEY, playerState.selectedSkin);
    localStorage.setItem(STORAGE_MAPS_KEY, JSON.stringify(playerState.unlockedMaps));
    localStorage.setItem(STORAGE_SELECTED_MAP_KEY, playerState.selectedMap);
    localStorage.setItem(`cf_xp_${userIdKey}`, String(playerState.xp));
    localStorage.setItem(`cf_level_${userIdKey}`, String(playerState.level));
  } catch (_) {}
}

const uiCache = {};
function setTxt(el, t) { if (el.textContent !== t) el.textContent = t; }
function setText(el, key, val) { if (uiCache[key] !== val) { uiCache[key] = val; el.textContent = val; } }
function updateUI() {
  const displayCoins = playerState.coins + (state === "playing" ? runCoins : 0);
  if (uiCache.name !== playerState.firstName) {
    uiCache.name = playerState.firstName;
    elPlayerName.textContent = playerState.firstName;
    elPlayerName.classList.toggle("dev-name", isDeveloper);
    elHudDevBadge.innerHTML = isDeveloper ? `<span class="dev-badge">👑 Розробник</span>` : "";
  }
  setText(elTotalCoins, "tc", displayCoins);
  setText(elStartCoins, "sc", playerState.coins);
  setText(elStartBest, "sb", playerState.bestScore);
  setText(elShopTotalCoins, "shc", displayCoins);
  setText(elHudLevel, "lvl", playerState.level || 1);
}
updateUI();

/* ---------------- Sound effects (synthesized, no files needed) ---------------- */
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { audioCtx = null; }
  }
  return audioCtx;
}
function playTone(freq, duration, type, startGain, glideTo) {
  const vol = (startGain || 0.2) * settings.sfx;
  if (vol < 0.001) return;
  const ctxA = getAudioCtx();
  if (!ctxA) return;
  if (ctxA.state === "suspended") ctxA.resume().catch(() => {});
  const osc = ctxA.createOscillator();
  const gain = ctxA.createGain();
  osc.type = type || "sine";
  osc.frequency.setValueAtTime(freq, ctxA.currentTime);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, ctxA.currentTime + duration);
  gain.gain.setValueAtTime(vol, ctxA.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctxA.currentTime + duration);
  osc.connect(gain);
  gain.connect(ctxA.destination);
  osc.start();
  osc.stop(ctxA.currentTime + duration);
}
function sfxJump() { playTone(520, 0.12, "square", 0.15, 760); }
function sfxCoin() { playTone(880, 0.18, "triangle", 0.22, 1400); }
function sfxCrash() { playTone(160, 0.35, "sawtooth", 0.25, 40); }
function sfxCaseWin() { playTone(660, 0.22, "triangle", 0.25, 1320); }

/* ---------------- Haptic feedback (Telegram WebApp) ---------------- */
function haptic(kind, style) {
  if (!settings.haptics) return;
  try {
    const hf = tg?.HapticFeedback;
    if (!hf) return;
    if (kind === "impact") hf.impactOccurred(style || "light");
    else if (kind === "notification") hf.notificationOccurred(style || "success");
    else if (kind === "selection") hf.selectionChanged();
  } catch (_) {}
}

/* ---------------- Calm background music (synthesized, looping) ---------------- */
const MUSIC_MUTE_KEY = "cf_music_muted";
let musicMuted = localStorage.getItem(MUSIC_MUTE_KEY) === "1";
let musicGainNode = null;
let musicStarted = false;
let melodyTimer = null;
let melodyIndex = 0;
let beatPulse = 0;

const MELODY_NOTES = [
  523.25, 587.33, 659.25, 587.33, 523.25, 440.00, 493.88, 440.00,
  523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 440.00,
];
const NOTE_DURATION = 0.72;

function musicLevel() { return musicMuted ? 0 : 0.13 * settings.music; }

function ensureMusicGain() {
  const ctxA = getAudioCtx();
  if (!ctxA) return null;
  if (!musicGainNode) {
    musicGainNode = ctxA.createGain();
    musicGainNode.gain.value = musicLevel();
    musicGainNode.connect(ctxA.destination);
  }
  return musicGainNode;
}

function playMusicNote(freq, duration, gainMul) {
  const ctxA = getAudioCtx();
  const bus = ensureMusicGain();
  if (!ctxA || !bus) return;
  const osc = ctxA.createOscillator();
  const noteGain = ctxA.createGain();
  osc.type = "triangle";
  osc.frequency.value = freq;
  const now = ctxA.currentTime;
  noteGain.gain.setValueAtTime(0, now);
  noteGain.gain.linearRampToValueAtTime(gainMul ?? 1, now + 0.09);
  noteGain.gain.linearRampToValueAtTime(0, now + duration);
  osc.connect(noteGain);
  noteGain.connect(bus);
  osc.start(now);
  osc.stop(now + duration + 0.05);
}

function scheduleNextNote() {
  beatPulse = 1;
  if (!musicMuted && settings.music > 0) {
    const freq = MELODY_NOTES[melodyIndex % MELODY_NOTES.length];
    playMusicNote(freq, NOTE_DURATION * 0.92, 1);
    if (melodyIndex % 2 === 0) playMusicNote(freq / 2, NOTE_DURATION * 1.8, 0.45);
  }
  melodyIndex++;
  melodyTimer = setTimeout(scheduleNextNote, NOTE_DURATION * 1000);
}

function startMusic() {
  if (musicStarted) return;
  musicStarted = true;
  ensureMusicGain();
  scheduleNextNote();
}

function setMusicMuted(muted) {
  musicMuted = muted;
  try { localStorage.setItem(MUSIC_MUTE_KEY, muted ? "1" : "0"); } catch (_) {}
  const bus = ensureMusicGain();
  if (bus) bus.gain.value = musicLevel();
  elMusicToggleBtn.textContent = muted ? "🔇" : "🔊";
}

elMusicToggleBtn.textContent = musicMuted ? "🔇" : "🔊";
elMusicToggleBtn.addEventListener("click", () => {
  setMusicMuted(!musicMuted);
  haptic("selection");
});

/* ---------------- Settings UI ---------------- */
const settingsScreen = document.getElementById("settings-screen");
const setHaptics = document.getElementById("set-haptics");
const setSfx = document.getElementById("set-sfx");
const setMusic = document.getElementById("set-music");
setHaptics.checked = settings.haptics;
setSfx.value = Math.round(settings.sfx * 100);
setMusic.value = Math.round(settings.music * 100);

function openSettings(open) {
  settingsOpen = open;
  settingsScreen.classList.toggle("hidden", !open);
}
document.getElementById("settings-btn").addEventListener("click", () => openSettings(true));
document.getElementById("settings-close").addEventListener("click", () => openSettings(false));
setHaptics.addEventListener("change", () => {
  settings.haptics = setHaptics.checked;
  saveSettings();
  if (settings.haptics) haptic("impact", "medium");
});
setSfx.addEventListener("input", () => { settings.sfx = setSfx.value / 100; saveSettings(); });
setSfx.addEventListener("change", () => sfxCoin());
setMusic.addEventListener("input", () => {
  settings.music = setMusic.value / 100;
  saveSettings();
  const b = ensureMusicGain();
  if (b) b.gain.value = musicLevel();
});

/* ---------------- Floating "+1" / glow feedback on coin pickup ---------------- */
let floatTexts = [];
let coinBursts = [];
function spawnCoinFeedback(x, y, amountOrLabel) {
  const label = typeof amountOrLabel === "string" ? amountOrLabel : `+${amountOrLabel ?? 1}`;
  floatTexts.push({ x, y, life: 0.9, maxLife: 0.9, text: label });
  coinBursts.push({ x, y, life: 0.5, maxLife: 0.5, r: 6 });
}
function updateAndDrawFeedback(dt) {
  for (let i = floatTexts.length - 1; i >= 0; i--) {
    const f = floatTexts[i];
    f.life -= dt;
    f.y -= 48 * dt;
    if (f.life <= 0) { floatTexts.splice(i, 1); continue; }
    const alpha = Math.max(0, f.life / f.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = "900 22px -apple-system, Roboto, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillText(f.text, f.x + 1.5, f.y + 1.5);
    ctx.fillStyle = "#fde047";
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }
  for (let i = coinBursts.length - 1; i >= 0; i--) {
    const b = coinBursts[i];
    b.life -= dt;
    if (b.life <= 0) { coinBursts.splice(i, 1); continue; }
    const t = 1 - b.life / b.maxLife;
    const alpha = Math.max(0, 1 - t);
    const radius = b.r + t * 26;
    ctx.save();
    ctx.globalAlpha = alpha * 0.8;
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(b.x, b.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/* ---------------- API ---------------- */
async function callFlightApi(payload) {
  const initData = tg?.initData || "";
  if (!initData) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(SUPABASE_FN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      },
      body: JSON.stringify({ initData, ...payload }),
      signal: controller.signal,
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

let playerPatchToken = 0;
function nextPlayerPatchToken() {
  return ++playerPatchToken;
}

function applyPlayerPatch(player) {
  if (!player) return;
  playerState.coins = player.coins ?? playerState.coins;
  playerState.xp = player.xp ?? playerState.xp;
  playerState.level = player.level ?? playerState.level;
  playerState.bestScore = Math.max(playerState.bestScore, player.best_score ?? 0);

  const serverSkins = parseListField(player.unlocked_skins, ALL_SKIN_ORDER, "snowman");
  playerState.unlockedSkins = [...new Set([...playerState.unlockedSkins, ...serverSkins])];
  if (player.selected_skin && ALL_SKIN_ORDER.includes(player.selected_skin)) {
    playerState.selectedSkin = player.selected_skin;
  }

  const serverMaps = parseListField(player.unlocked_maps, MAP_ORDER, "forest");
  playerState.unlockedMaps = [...new Set([...playerState.unlockedMaps, ...serverMaps])];
  if (player.selected_map && MAP_ORDER.includes(player.selected_map)) {
    playerState.selectedMap = player.selected_map;
  }

  persistLocal();
  cachesReady && buildCaches();
}

/* ---------------- Inventory ---------------- */
function renderInventory() {
  elInventoryGrid.innerHTML = ALL_SKIN_ORDER.map((key) => {
    const meta = ALL_SKIN_META[key];
    const rarity = RARITY_META[meta.rarity] || RARITY_META.common;
    const unlocked = playerState.unlockedSkins.includes(key);
    const active = playerState.selectedSkin === key;
    return `
      <div class="skin-card rarity-${meta.rarity || "common"} ${active ? "active" : ""} ${unlocked ? "" : "locked"}" data-skin="${key}" style="--rarity-color:${rarity.color}">
        <div class="skin-rarity-tag" style="color:${rarity.color}">${rarity.label}</div>
        <img class="skin-thumb" src="${meta.file}" alt="${meta.name}"
             onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'skin-emoji',textContent:'${meta.emoji}'}))" />
        <div class="skin-name">${meta.name}</div>
        ${active ? `<div class="skin-equipped-tag">Надіто</div>` : (unlocked ? "" : `<div class="skin-equipped-tag" style="color:#94a3b8;background:rgba(148,163,184,0.15);">Заблоковано</div>`)}
      </div>
    `;
  }).join("");

  elInventoryGrid.querySelectorAll(".skin-card").forEach((card) => {
    card.addEventListener("click", () => {
      const key = card.dataset.skin;
      if (!playerState.unlockedSkins.includes(key)) return;
      selectSkin(key);
    });
  });
}

let selectSkinSeq = 0;
async function selectSkin(key) {
  if (key === playerState.selectedSkin) return;
  if (!playerState.unlockedSkins.includes(key)) return;

  const mySeq = ++selectSkinSeq;
  nextPlayerPatchToken();

  const prevSkin = playerState.selectedSkin;
  playerState.selectedSkin = key;
  persistLocal();
  renderInventory();

  if (tg?.initData) {
    try {
      const res = await callFlightApi({ action: "select_skin", skin: key });
      if (mySeq !== selectSkinSeq) return;

      if (res?.player) {
        const p = res.player;
        playerState.coins = p.coins ?? playerState.coins;
        playerState.bestScore = Math.max(playerState.bestScore, p.best_score ?? 0);
        const serverSkins = parseListField(p.unlocked_skins, ALL_SKIN_ORDER, "snowman");
        playerState.unlockedSkins = [...new Set([...playerState.unlockedSkins, ...serverSkins])];
        playerState.selectedSkin = p.selected_skin || key;
        persistLocal();
      }
      renderInventory();
    } catch (err) {
      console.error("select_skin failed:", err);
      if (mySeq !== selectSkinSeq) return;
      playerState.selectedSkin = prevSkin;
      persistLocal();
      renderInventory();
      if (elStartStatus) elStartStatus.textContent = `Помилка вибору скіна: ${err.message}`;
    }
  }
}

/* ---------------- Maps: preview rendering, buying, selecting ---------------- */

function drawImageCover(g, img, dx, dy, dw, dh) {
  const iw = img.naturalWidth, ih = img.naturalHeight;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale, sh = dh / scale;
  const sx = (iw - sw) / 2;
  const syRaw = (ih - sh) / 2;
  const sy = Math.max(0, syRaw - ih * 0.08);
  g.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}


function drawMapPreview(canvasEl, mapKey) {
  const meta = MAP_META[mapKey];
  const w = canvasEl.clientWidth || 300;
  const h = canvasEl.clientHeight || 110;
  const dprLocal = Math.min(window.devicePixelRatio || 1, 2);
  canvasEl.width = Math.round(w * dprLocal);
  canvasEl.height = Math.round(h * dprLocal);
  const g = canvasEl.getContext("2d");
  g.setTransform(dprLocal, 0, 0, dprLocal, 0, 0);

  if (meta.bgImageKey) {
    const rec = mapBgImages[meta.bgImageKey];
    if (rec && rec.loaded) {
      drawImageCover(g, rec.img, 0, 0, w, h);
      const pw = Math.max(16, w * 0.09);
      const gapY = h * 0.42;
      const gap = h * 0.4;
      g.fillStyle = meta.pipeBody;
      g.fillRect(w * 0.55, 0, pw, gapY - gap / 2);
      g.fillRect(w * 0.55, gapY + gap / 2, pw, h - 8 - (gapY + gap / 2));
      g.fillStyle = meta.pipeStripe;
      g.globalAlpha = 0.5;
      g.fillRect(w * 0.55, 0, pw, gapY - gap / 2);
      g.fillRect(w * 0.55, gapY + gap / 2, pw, h - 8 - (gapY + gap / 2));
      g.globalAlpha = 1;
      return;
    }
  }

  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, meta.sky[0]);
  sky.addColorStop(0.55, meta.sky[1]);
  sky.addColorStop(1, meta.sky[2]);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  for (let i = 0; i < 18; i++) {
    const sx = ((i * 9301 + 49297) % 233280) / 233280 * w;
    const sy = (((i * 7919 + 12345) % 233280) / 233280) * h * 0.55;
    g.fillStyle = `rgba(255,255,255,${0.3 + ((i * 37) % 10) / 20})`;
    g.beginPath(); g.arc(sx, sy, 1 + (i % 3) * 0.5, 0, Math.PI * 2); g.fill();
  }

  g.fillStyle = meta.moon;
  g.beginPath(); g.arc(w * 0.8, h * 0.22, h * 0.12, 0, Math.PI * 2); g.fill();

  g.fillStyle = meta.groundBody;
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(0, h - h * 0.4);
  g.quadraticCurveTo(w * 0.3, h - h * 0.6, w * 0.65, h - h * 0.38);
  g.quadraticCurveTo(w * 0.85, h - h * 0.28, w, h - h * 0.44);
  g.lineTo(w, h);
  g.fill();

  if (meta.decoType === "trees") {
    drawFirTreeGeneric(g, w * 0.22, h - 6, h * 0.42, meta.decoColorNear);
    drawFirTreeGeneric(g, w * 0.42, h - 4, h * 0.32, meta.decoColorFar);
    drawFirTreeGeneric(g, w * 0.78, h - 6, h * 0.46, meta.decoColorNear);
  } else if (meta.decoType === "fair") {
    drawFairStallGeneric(g, w * 0.18, h - 6, h * 0.36, w * 0.2, meta.decoColorNear);
    drawFairStallGeneric(g, w * 0.46, h - 5, h * 0.3, w * 0.17, meta.decoColorFar);
    drawFirTreeGeneric(g, w * 0.78, h - 6, h * 0.42, meta.decoColorNear);
  } else {
    drawBuildingGeneric(g, w * 0.14, h - 2, h * 0.5, h * 0.22, meta.decoColorNear);
    drawBuildingGeneric(g, w * 0.38, h - 2, h * 0.68, h * 0.26, meta.decoColorFar);
    drawBuildingGeneric(g, w * 0.66, h - 2, h * 0.56, h * 0.24, meta.decoColorNear);
    drawBuildingGeneric(g, w * 0.88, h - 2, h * 0.4, h * 0.2, meta.decoColorFar);
  }

  g.fillStyle = meta.groundTop;
  g.fillRect(0, h - 8, w, 8);

  const pw = Math.max(16, w * 0.09);
  const gapY = h * 0.42;
  const gap = h * 0.4;
  g.fillStyle = meta.pipeBody;
  g.fillRect(w * 0.55, 0, pw, gapY - gap / 2);
  g.fillRect(w * 0.55, gapY + gap / 2, pw, h - 8 - (gapY + gap / 2));
  g.fillStyle = meta.pipeStripe;
  g.globalAlpha = 0.5;
  g.fillRect(w * 0.55, 0, pw, gapY - gap / 2);
  g.fillRect(w * 0.55, gapY + gap / 2, pw, h - 8 - (gapY + gap / 2));
  g.globalAlpha = 1;
}

function drawFairStallGeneric(g, x, baseY, hgt, w, color) {
  const top = baseY - hgt;
  g.fillStyle = color;
  g.fillRect(x - w / 2, top + hgt * 0.28, w, hgt * 0.72);
  g.fillStyle = "#f59e0b";
  g.beginPath();
  g.moveTo(x - w * 0.62, top + hgt * 0.32);
  g.lineTo(x + w * 0.62, top + hgt * 0.32);
  g.lineTo(x, top);
  g.closePath();
  g.fill();
  g.fillStyle = "#fde68a";
  g.fillRect(x - w * 0.3, top + hgt * 0.46, w * 0.6, hgt * 0.22);
  const bulbs = 4;
  for (let b = 0; b < bulbs; b++) {
    const bx = x - w * 0.4 + b * ((w * 0.8) / (bulbs - 1));
    g.fillStyle = b % 2 === 0 ? "#fde047" : "#fb7185";
    g.beginPath();
    g.arc(bx, top + hgt * 0.35, 2.2, 0, Math.PI * 2);
    g.fill();
  }
}

function drawFirTreeGeneric(g, x, baseY, hgt, color) {
  const w = hgt * 0.58;
  g.fillStyle = color;
  for (let k = 0; k < 3; k++) {
    const tw = w * (1 - k * 0.22);
    const y0 = baseY - hgt * 0.12 - k * hgt * 0.25;
    const tierH = hgt * 0.42;
    const y1 = y0 - tierH;
    g.beginPath();
    g.moveTo(x - tw / 2, y0);
    g.lineTo(x + tw / 2, y0);
    g.lineTo(x, y1);
    g.closePath();
    g.fill();
  }
}

function drawBuildingGeneric(g, x, baseY, hgt, w, color) {
  const top = baseY - hgt;
  g.fillStyle = color;
  g.fillRect(x - w / 2, top, w, hgt);
  const rows = Math.max(2, Math.floor(hgt / 14));
  const cols = Math.max(2, Math.floor(w / 10));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = x - w / 2 + 4 + c * ((w - 8) / (cols - 1 || 1));
      const wy = top + 6 + r * ((hgt - 12) / (rows - 1 || 1));
      const lit = ((r * cols + c + Math.round(x)) % 3) !== 0;
      g.fillStyle = lit ? "#fde68a" : "rgba(255,255,255,0.12)";
      g.fillRect(wx - 1.2, wy - 1.2, 2.4, 2.4);
    }
  }
}

function drawCrystalClusterGeneric(g, x, baseY, hgt, color) {
  const w = hgt * 0.5;
  const spikes = [
    { dx: -w * 0.3, h: hgt * 0.85, w: w * 0.22 },
    { dx: 0,         h: hgt,        w: w * 0.28 },
    { dx: w * 0.32,  h: hgt * 0.65, w: w * 0.2 },
  ];
  for (const s of spikes) {
    const top = baseY - s.h;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x + s.dx - s.w / 2, baseY);
    g.lineTo(x + s.dx + s.w / 2, baseY);
    g.lineTo(x + s.dx, top);
    g.closePath();
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.28)";
    g.beginPath();
    g.moveTo(x + s.dx, top);
    g.lineTo(x + s.dx + s.w * 0.12, top + s.h * 0.4);
    g.lineTo(x + s.dx - s.w * 0.08, top + s.h * 0.4);
    g.closePath();
    g.fill();
  }
  g.fillStyle = "rgba(226,232,240,0.5)";
  g.beginPath();
  g.ellipse(x, baseY - 2, w * 0.55, hgt * 0.06, 0, 0, Math.PI * 2);
  g.fill();
}

function renderMaps() {
  if (!elMapGrid) return;
  elMapGrid.innerHTML = MAP_ORDER.map((key) => {
    const meta = MAP_META[key];
    const unlocked = playerState.unlockedMaps.includes(key);
    const active = playerState.selectedMap === key;
    const canAfford = playerState.coins >= meta.price;
    let actionHtml;
    if (active) {
      actionHtml = `<span class="map-badge-active">✅ Активна</span>`;
    } else if (unlocked) {
      actionHtml = `<button class="map-select-btn" data-select-map="${key}" type="button">Обрати</button>`;
    } else {
      actionHtml = `<button class="map-buy-btn" data-buy-map="${key}" type="button" ${canAfford ? "" : "disabled"}>Купити за ${meta.price} 🪙</button>`;
    }
    return `
      <div class="map-card ${active ? "active" : ""} ${unlocked ? "" : "locked"}" data-map-card="${key}">
        <div class="map-preview">
          <canvas data-map-canvas="${key}"></canvas>
          ${unlocked ? "" : `<div class="map-badge-lock-overlay">🔒</div>`}
        </div>
        <div class="map-info">
          <div class="map-name-wrap">
            <div class="map-name">${meta.emoji} ${meta.name}</div>
            <div class="map-desc">${meta.desc}</div>
          </div>
          <div class="map-action">${actionHtml}</div>
        </div>
      </div>
    `;
  }).join("");

  MAP_ORDER.forEach((key) => {
    const c = elMapGrid.querySelector(`canvas[data-map-canvas="${key}"]`);
    if (c) drawMapPreview(c, key);
  });

  elMapGrid.querySelectorAll("[data-buy-map]").forEach((btn) => {
    btn.addEventListener("click", () => buyMap(btn.dataset.buyMap));
  });
  elMapGrid.querySelectorAll("[data-select-map]").forEach((btn) => {
    btn.addEventListener("click", () => selectMap(btn.dataset.selectMap));
  });
}

let selectMapSeq = 0;
async function selectMap(key) {
  if (key === playerState.selectedMap) return;
  if (!playerState.unlockedMaps.includes(key)) return;

  const mySeq = ++selectMapSeq;
  nextPlayerPatchToken();

  const prevMap = playerState.selectedMap;
  playerState.selectedMap = key;
  persistLocal();
  renderMaps();
  cachesReady && buildCaches();
  sfxCoin();
  haptic("selection");

  if (tg?.initData) {
    try {
      const res = await callFlightApi({ action: "select_map", map: key });
      if (mySeq !== selectMapSeq) return;

      if (res?.player) {
        const p = res.player;
        playerState.coins = p.coins ?? playerState.coins;
        playerState.bestScore = Math.max(playerState.bestScore, p.best_score ?? 0);
        const serverMaps = parseListField(p.unlocked_maps, MAP_ORDER, "forest");
        playerState.unlockedMaps = [...new Set([...playerState.unlockedMaps, ...serverMaps])];
        playerState.selectedMap = p.selected_map || key;
        persistLocal();
      }
      renderMaps();
      cachesReady && buildCaches();
    } catch (err) {
      console.error("select_map failed:", err);
      if (mySeq !== selectMapSeq) return;
      playerState.selectedMap = prevMap;
      persistLocal();
      renderMaps();
      cachesReady && buildCaches();
      if (elStartStatus) {
        elStartStatus.textContent = `Не вдалося змінити карту: ${err.message}`;
      }
    }
  }
}

async function buyMap(key) {
  const meta = MAP_META[key];
  if (!meta || playerState.unlockedMaps.includes(key)) return;
  if (playerState.coins < meta.price) {
    haptic("notification", "warning");
    return;
  }

  if (tg?.initData) {
    try {
      nextPlayerPatchToken();
      const res = await callFlightApi({ action: "buy_map", map: key });
      if (!res?.ok) throw new Error(res?.error || "Помилка покупки");

      const p = res.player;
      if (p) {
        playerState.coins = p.coins ?? playerState.coins;
        playerState.bestScore = Math.max(playerState.bestScore, p.best_score ?? 0);
        const serverMaps = parseListField(p.unlocked_maps, MAP_ORDER, "forest");
        playerState.unlockedMaps = [...new Set([...playerState.unlockedMaps, ...serverMaps, key])];
        playerState.selectedMap = p.selected_map || key;
        persistLocal();
      }
      updateUI();
      renderMaps();
      cachesReady && buildCaches();
      sfxCaseWin();
      haptic("notification", "success");
    } catch (err) {
      console.error(err);
      haptic("notification", "error");
      if (elStartStatus) {
        elStartStatus.textContent = `Не вдалося купити карту: ${err.message}`;
      }
    }
    return;
  }

  playerState.coins -= meta.price;
  if (!playerState.unlockedMaps.includes(key)) playerState.unlockedMaps.push(key);
  playerState.selectedMap = key;
  persistLocal();
  updateUI();
  renderMaps();
  cachesReady && buildCaches();
  sfxCaseWin();
  haptic("notification", "success");
}

/* ---------------- Case opening (roulette animation) — generic controller ---------------- */
const CHEST_COST = 100;
const CHEST2_COST = 150;

function skinCardHtml(skinKey) {
  const meta = ALL_SKIN_META[skinKey];
  const rarity = RARITY_META[meta.rarity] || RARITY_META.common;
  return `<div class="roulette-card rarity-${meta.rarity || "common"}" style="--rarity-color:${rarity.color}">
    <div class="roulette-rarity-tag" style="color:${rarity.color}">${rarity.label}</div>
    <img class="roulette-thumb" src="${meta.file}" alt="${meta.name}"
         onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'roulette-emoji',textContent:'${meta.emoji}'}))" />
    <div class="roulette-name">${meta.name}</div>
  </div>`;
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function makeCaseController({ pool, cost, trackEl, wrapEl, statusEl, btnEl, mode }) {
  let opening = false;

  function buildRouletteTrack(finalSkin) {
    trackEl.style.transition = "none";
    trackEl.style.transform = "translateX(0px)";
    const totalItems = 34;
    const winIndex = 28;
    let html = "";
    for (let i = 0; i < totalItems; i++) {
      const skin = i === winIndex ? finalSkin : pool[Math.floor(Math.random() * pool.length)];
      html += skinCardHtml(skin);
    }
    trackEl.innerHTML = html;
    return winIndex;
  }

  async function runRouletteAnimation(finalSkin) {
    wrapEl.classList.remove("hidden");
    const winIndex = buildRouletteTrack(finalSkin);
    await nextFrame();

    const cardEl = trackEl.children[winIndex];
    const trackStyles = getComputedStyle(trackEl);
    const gap = parseFloat(trackStyles.columnGap || trackStyles.gap || "10") || 10;
    const cardWidth = cardEl.offsetWidth;
    const step = cardWidth + gap;
    const wrapWidth = wrapEl.clientWidth;
    const targetX = -(winIndex * step - wrapWidth / 2 + cardWidth / 2);

    trackEl.style.transition = "transform 3.2s cubic-bezier(0.09, 0.72, 0.18, 1)";
    trackEl.style.transform = `translateX(${targetX}px)`;

    await new Promise((resolve) => setTimeout(resolve, 3300));
    cardEl.classList.add("win");
    sfxCaseWin();
    haptic("notification", "success");
    await new Promise((resolve) => setTimeout(resolve, 900));
    wrapEl.classList.add("hidden");
  }

  async function open() {
    if (opening) return;
    if (playerState.coins < cost) {
      statusEl.textContent = `Недостатньо монет (потрібно ${cost} 🪙)`;
      haptic("notification", "warning");
      return;
    }

    opening = true;
    btnEl.disabled = true;
    statusEl.textContent = "Відкриваємо кейс...";

    let wonSkin = null;

    try {
      nextPlayerPatchToken();
      if (tg?.initData) {
        const res = await callFlightApi({ action: "open_case", mode });
        if (!res?.ok) throw new Error(res?.error || "Помилка кейсу");
        wonSkin = res.wonSkin;
        applyPlayerPatch(res.player);
      } else {
        wonSkin = pool[Math.floor(Math.random() * pool.length)];
        playerState.coins -= cost;
        if (!playerState.unlockedSkins.includes(wonSkin)) playerState.unlockedSkins.push(wonSkin);
        playerState.selectedSkin = wonSkin;
        persistLocal();
      }

      updateUI();
      statusEl.textContent = "";
      await runRouletteAnimation(wonSkin);
      renderInventory();
      statusEl.textContent = `Випало: ${ALL_SKIN_META[wonSkin].name}! Скін надіто. 🎉`;
    } catch (err) {
      console.error(err);
      statusEl.textContent = `Не вдалося відкрити кейс: ${err.message}`;
    } finally {
      opening = false;
      btnEl.disabled = false;
    }
  }

  btnEl.addEventListener("click", open);
}

makeCaseController({
  pool: CASE_POOL,
  cost: CHEST_COST,
  trackEl: elCaseRouletteTrack,
  wrapEl: elCaseRouletteWrap,
  statusEl: elCaseStatus,
  btnEl: elOpenCaseBtn,
  mode: "chest",
});

makeCaseController({
  pool: CASE2_POOL,
  cost: CHEST2_COST,
  trackEl: elCase2RouletteTrack,
  wrapEl: elCase2RouletteWrap,
  statusEl: elCase2Status,
  btnEl: elOpenCase2Btn,
  mode: "chest2",
});

/* ---------------- Case 3: Hogwarts (limited-time, mixed rarity + coin prizes) ---------------- */
const CHEST3_COST = 10;
const elOpenCase3Btn = document.getElementById("open-case3-btn");
const elCase3Status = document.getElementById("case3-status");
const elCase3RouletteWrap = document.getElementById("case3-roulette-wrap");
const elCase3RouletteTrack = document.getElementById("case3-roulette-track");
const elCase3Timer = document.getElementById("case3-timer");
const elCase3Section = document.getElementById("case3-section");

function case3PrizeCardHtml(prize) {
  if (prize.type === "coins") {
    return `<div class="roulette-card roulette-card-coins">
      <div class="roulette-coin-icon">🪙</div>
      <div class="roulette-name">+${prize.amount}</div>
    </div>`;
  }
  const meta = ALL_SKIN_META[prize.skin];
  const rarity = RARITY_META[meta.rarity] || RARITY_META.common;
  return `<div class="roulette-card rarity-${meta.rarity}" style="--rarity-color:${rarity.color}">
    <div class="roulette-rarity-tag" style="color:${rarity.color}">${rarity.label}</div>
    <img class="roulette-thumb" src="${meta.file}" alt="${meta.name}"
         onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'roulette-emoji',textContent:'${meta.emoji}'}))" />
    <div class="roulette-name">${meta.name}</div>
  </div>`;
}

function pickCase3PrizeLocally() {
  const total = CASE3_PRIZES.reduce((acc, p) => acc + p.weight, 0);
  let r = Math.random() * total;
  for (const p of CASE3_PRIZES) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return CASE3_PRIZES[CASE3_PRIZES.length - 1];
}

let case3Opening = false;
async function openCase3() {
  if (case3Opening) return;
  if (playerState.coins < CHEST3_COST) {
    elCase3Status.textContent = `Недостатньо монет (потрібно ${CHEST3_COST} 🪙)`;
    haptic("notification", "warning");
    return;
  }

  case3Opening = true;
  elOpenCase3Btn.disabled = true;
  elCase3Status.textContent = "Відкриваємо кейс...";

  let wonPrize = null;

  try {
    nextPlayerPatchToken();
    if (tg?.initData) {
      const res = await callFlightApi({ action: "open_case", mode: "chest3" });
      if (!res?.ok) throw new Error(res?.error || "Помилка кейсу");
      wonPrize = res.wonPrize;
      applyPlayerPatch(res.player);
    } else {
      wonPrize = pickCase3PrizeLocally();
      playerState.coins -= CHEST3_COST;
      if (wonPrize.type === "coins") {
        playerState.coins += wonPrize.amount;
      } else {
        if (!playerState.unlockedSkins.includes(wonPrize.skin)) playerState.unlockedSkins.push(wonPrize.skin);
        playerState.selectedSkin = wonPrize.skin;
      }
      persistLocal();
    }

    updateUI();
    elCase3Status.textContent = "";
    await runCase3RouletteAnimation(wonPrize);
    renderInventory();

    if (wonPrize.type === "coins") {
      elCase3Status.textContent = `Випало: +${wonPrize.amount} 🪙! 🎉`;
    } else {
      const meta = ALL_SKIN_META[wonPrize.skin];
      const rarity = RARITY_META[meta.rarity] || RARITY_META.common;
      elCase3Status.textContent = `Випало: ${meta.name} (${rarity.label})! Скін надіто. 🎉`;
    }
  } catch (err) {
    console.error(err);
    elCase3Status.textContent = `Не вдалося відкрити кейс: ${err.message}`;
  } finally {
    case3Opening = false;
    elOpenCase3Btn.disabled = false;
  }
}

async function runCase3RouletteAnimation(finalPrize) {
  elCase3RouletteWrap.classList.remove("hidden");
  elCase3RouletteTrack.style.transition = "none";
  elCase3RouletteTrack.style.transform = "translateX(0px)";

  const totalItems = 34;
  const winIndex = 28;
  let html = "";
  for (let i = 0; i < totalItems; i++) {
    const prize = i === winIndex ? finalPrize : pickCase3PrizeLocally();
    html += case3PrizeCardHtml(prize);
  }
  elCase3RouletteTrack.innerHTML = html;
  await nextFrame();

  const cardEl = elCase3RouletteTrack.children[winIndex];
  const trackStyles = getComputedStyle(elCase3RouletteTrack);
  const gap = parseFloat(trackStyles.columnGap || trackStyles.gap || "10") || 10;
  const cardWidth = cardEl.offsetWidth;
  const step = cardWidth + gap;
  const wrapWidth = elCase3RouletteWrap.clientWidth;
  const targetX = -(winIndex * step - wrapWidth / 2 + cardWidth / 2);

  elCase3RouletteTrack.style.transition = "transform 3.2s cubic-bezier(0.09, 0.72, 0.18, 1)";
  elCase3RouletteTrack.style.transform = `translateX(${targetX}px)`;

  await new Promise((resolve) => setTimeout(resolve, 3300));
  cardEl.classList.add("win");
  sfxCaseWin();
  haptic("notification", "success");
  await new Promise((resolve) => setTimeout(resolve, 900));
  elCase3RouletteWrap.classList.add("hidden");
}

if (elOpenCase3Btn) {
  elOpenCase3Btn.addEventListener("click", openCase3);
}

function formatCase3Countdown(ms) {
  if (ms <= 0) return "Завершено";
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}д ${h}г ${m}хв`;
  if (h > 0) return `${h}г ${m}хв ${s}с`;
  return `${m}хв ${s}с`;
}

function updateCase3Timer() {
  if (!elCase3Timer) return;
  const left = case3TimeLeftMs();
  if (left <= 0) {
    elCase3Timer.textContent = "⏳ Подія завершена";
    elCase3Timer.classList.add("case-timer-expired");
    if (elOpenCase3Btn) elOpenCase3Btn.disabled = true;
    if (elCase3Section) elCase3Section.classList.add("case-expired");
    return;
  }
  elCase3Timer.textContent = `⏳ Залишилось: ${formatCase3Countdown(left)}`;
  elCase3Timer.classList.toggle("case-timer-urgent", left < 24 * 60 * 60 * 1000);
}
updateCase3Timer();
setInterval(updateCase3Timer, 1000);

renderInventory();

/* ---------------- Казино: колесо фортуни ---------------- */
const CASINO_COST = 200;
const CASINO_PRIZES = [
  { amount: 1000, weight: 1,  color: "#f43f5e" },
  { amount: 800,  weight: 2,  color: "#fb923c" },
  { amount: 500,  weight: 4,  color: "#facc15" },
  { amount: 300,  weight: 6,  color: "#a3e635" },
  { amount: 200,  weight: 10, color: "#34d399" },
  { amount: 150,  weight: 7,  color: "#2dd4bf" },
  { amount: 130,  weight: 8,  color: "#38bdf8" },
  { amount: 120,  weight: 9,  color: "#818cf8" },
  { amount: 100,  weight: 11, color: "#a78bfa" },
  { amount: 80,   weight: 12, color: "#e879f9" },
  { amount: 50,   weight: 13, color: "#f472b6" },
  { amount: 20,   weight: 11, color: "#fb7185" },
  { amount: 1,    weight: 6,  color: "#94a3b8" },
];
const CASINO_TOTAL_SEGMENTS = CASINO_PRIZES.reduce((acc, p) => acc + p.weight, 0);

const elWheelCanvas = document.getElementById("wheel-canvas");
const elWheelCenterBtn = document.getElementById("wheel-center-btn");
const elWheelCenterLabel = document.getElementById("wheel-center-label");
const elCasinoStatus = document.getElementById("casino-status");

let wheelSpinning = false;
let wheelCurrentRotation = 0;

function drawWheel() {
  if (!elWheelCanvas) return;
  const ctxW = elWheelCanvas.getContext("2d");
  const size = elWheelCanvas.width;
  const cx = size / 2, cy = size / 2;
  const radius = size / 2 - 4;
  ctxW.clearRect(0, 0, size, size);

  let startAngle = -Math.PI / 2;
  for (const prize of CASINO_PRIZES) {
    const sweep = (prize.weight / CASINO_TOTAL_SEGMENTS) * Math.PI * 2;
    const endAngle = startAngle + sweep;

    ctxW.beginPath();
    ctxW.moveTo(cx, cy);
    ctxW.arc(cx, cy, radius, startAngle, endAngle);
    ctxW.closePath();
    ctxW.fillStyle = prize.color;
    ctxW.fill();
    ctxW.strokeStyle = "rgba(11, 18, 32, 0.9)";
    ctxW.lineWidth = 2;
    ctxW.stroke();

    const midAngle = startAngle + sweep / 2;
    ctxW.save();
    ctxW.translate(cx + Math.cos(midAngle) * radius * 0.66, cy + Math.sin(midAngle) * radius * 0.66);
    ctxW.rotate(midAngle + Math.PI / 2);
    ctxW.fillStyle = "#0b1220";
    ctxW.font = "900 15px -apple-system, Roboto, sans-serif";
    ctxW.textAlign = "center";
    ctxW.textBaseline = "middle";
    ctxW.fillText(String(prize.amount), 0, 0);
    ctxW.restore();

    startAngle = endAngle;
  }

  ctxW.beginPath();
  ctxW.arc(cx, cy, radius * 0.22, 0, Math.PI * 2);
  ctxW.fillStyle = "#0b1220";
  ctxW.fill();
}
drawWheel();

function wheelAngleForPrize(amount) {
  let acc = 0;
  for (const prize of CASINO_PRIZES) {
    const segDeg = (prize.weight / CASINO_TOTAL_SEGMENTS) * 360;
    if (prize.amount === amount) {
      const inset = segDeg * 0.15;
      return acc + inset + Math.random() * Math.max(1, segDeg - inset * 2);
    }
    acc += segDeg;
  }
  return 0;
}

function setCasinoStatus(text, cls) {
  if (!elCasinoStatus) return;
  elCasinoStatus.textContent = text || "";
  elCasinoStatus.classList.remove("win", "lose", "err");
  if (cls) elCasinoStatus.classList.add(cls);
}

async function spinWheel() {
  if (wheelSpinning) return;
  if (playerState.coins < CASINO_COST) {
    setCasinoStatus(`Недостатньо монет (потрібно ${CASINO_COST} 🪙)`, "err");
    haptic("notification", "warning");
    return;
  }

  wheelSpinning = true;
  elWheelCenterBtn.classList.add("disabled", "spinning");
  elWheelCenterLabel.textContent = "Крутимо...";
  setCasinoStatus("Крутимо колесо...");

  let wonAmount = null;
  let serverPlayer = null;

  try {
    nextPlayerPatchToken();
    if (tg?.initData) {
      const res = await callFlightApi({ action: "open_case", mode: "casino" });
      if (!res?.ok) throw new Error(res?.error || "Помилка казино");
      wonAmount = Number(res.wonCoins);
      if (!CASINO_PRIZES.some((p) => p.amount === wonAmount)) {
        throw new Error(`Невідомий приз від сервера: ${wonAmount}`);
      }
      serverPlayer = res.player || null;
      // Списуємо ставку візуально до закінчення прокруту, фінальний баланс застосуємо після зупинки
      playerState.coins = Math.max(0, playerState.coins - CASINO_COST);
    } else {
      let r = Math.random() * CASINO_TOTAL_SEGMENTS;
      for (const p of CASINO_PRIZES) {
        r -= p.weight;
        if (r <= 0) { wonAmount = p.amount; break; }
      }
      if (wonAmount == null) wonAmount = CASINO_PRIZES[CASINO_PRIZES.length - 1].amount;
      playerState.coins = Math.max(0, playerState.coins - CASINO_COST);
    }

    updateUI();

    // Точний розрахунок кута з нормалізацією по 360°, щоб сектор гарантовано ставав під верхню стрілку
    const targetSectorAngle = wheelAngleForPrize(wonAmount);
    const desiredFinalMod = (360 - (targetSectorAngle % 360)) % 360;
    const currentMod = ((wheelCurrentRotation % 360) + 360) % 360;
    const deltaToTarget = (desiredFinalMod - currentMod + 360) % 360;
    const extraSpins = (5 + Math.floor(Math.random() * 3)) * 360;

    wheelCurrentRotation += extraSpins + deltaToTarget;
    elWheelCanvas.style.transform = `rotate(${wheelCurrentRotation}deg)`;

    await new Promise((resolve) => setTimeout(resolve, 4300));

    if (serverPlayer) {
      applyPlayerPatch(serverPlayer);
    } else {
      playerState.coins += wonAmount;
      persistLocal();
    }

    const isBig = wonAmount >= 200;
    setCasinoStatus(
      isBig ? `🎉 Джекпот! Виграно ${wonAmount} 🪙!` : `Випало ${wonAmount} 🪙`,
      wonAmount >= CASINO_COST ? "win" : "lose"
    );
    if (isBig) {
      sfxCaseWin();
      haptic("notification", "success");
      spawnCoinFeedback(W / 2, H * 0.4, `🎰 +${wonAmount} 🪙`);
    } else {
      sfxCoin();
      haptic(wonAmount >= CASINO_COST ? "notification" : "impact", wonAmount >= CASINO_COST ? "success" : "light");
    }
    updateUI();
  } catch (err) {
    console.error(err);
    setCasinoStatus(`Помилка: ${err.message}`, "err");
  } finally {
    wheelSpinning = false;
    elWheelCenterBtn.classList.remove("disabled", "spinning");
    elWheelCenterLabel.innerHTML = `Крутити<br/>${CASINO_COST} 🪙`;
  }
}

if (elWheelCenterBtn) {
  elWheelCenterBtn.addEventListener("click", spinWheel);
}

/* ---------------- Leaderboard: all-time + weekly, coins + distance + level ---------------- */
let activeLeaderPeriod = "all";
let activeLeaderSort = "coins";
const LB_LIMIT = 100;
const lb = { all: { coins: null, best_score: null, level: null }, weekly: { coins: null, best_score: null } };
const lbRank = { all: {}, weekly: {} };
const lbNeighbor = { all: {}, weekly: {} };
const lbError = { all: "", weekly: "" };
const periodBtns = document.querySelectorAll(".lb-period-btn");
const sortBtns = document.querySelectorAll(".lb-chip");
const elWeeklyNote = document.getElementById("lb-weekly-note");
const elResetTimer = document.getElementById("lb-reset-timer");

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function medal(rank) { return rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`; }

function nextWeeklyReset() {
  const n = new Date();
  const daysToMon = ((8 - n.getUTCDay()) % 7) || 7;
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + daysToMon);
}
function formatCountdown(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d > 0 ? `${d}д ${h}г ${mm}хв` : `${h}г ${mm}хв`;
}
function updateResetTimer() { elResetTimer.textContent = formatCountdown(nextWeeklyReset() - Date.now()); }
setInterval(() => { if (activeTab === "leaders" && activeLeaderPeriod === "weekly") updateResetTimer(); }, 30000);

function leaderRowHtml(rank, item, isMe, pinned, isTargetAbove = false) {
  const isDev = item.username && item.username.toLowerCase() === DEVELOPER_USERNAME.toLowerCase();
  const top = !pinned && rank <= 3 ? ` top${rank}` : "";
  const coinsMain = activeLeaderSort === "coins" ? "main" : "";
  const scoreMain = activeLeaderSort === "best_score" ? "main" : "";
  const levelMain = activeLeaderSort === "level" ? "main" : "";
  const fmt = (v) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("uk-UA"));
  return `
    <div class="leader-row${top} ${isMe ? "me" : ""} ${pinned ? "pinned" : ""} ${isTargetAbove ? "target-above" : ""}">
      <div class="leader-left">
        <span class="leader-rank">${pinned ? `#${rank}` : medal(rank)}</span>
        <div class="leader-names">
          <span class="leader-fname"><span class="leader-fname-text${isDev ? " dev-name" : ""}">${esc(item.first_name || "Гравець")}${isMe ? " (ти)" : ""}</span>${isDev ? ` <span class="dev-badge">👑 Розробник</span>` : ""}${isTargetAbove ? ` <span class="rival-tag">🎯 Ціль</span>` : ""}</span>
          ${item.username ? `<span class="leader-uname link" data-username="${esc(item.username)}">@${esc(item.username)}</span>` : ""}
        </div>
      </div>
      <div class="leader-stats">
        <span class="lb-stat ${levelMain}">⭐ ${fmt(item.level)}</span>
        <span class="lb-stat ${coinsMain}">🪙 ${fmt(item.coins)}</span>
        <span class="lb-stat ${scoreMain}">🏁 ${fmt(item.best_score)}</span>
      </div>
    </div>`;
}

function renderLeaders() {
  if (activeTab !== "leaders") return;
  const period = activeLeaderPeriod, sort = activeLeaderSort;
  elWeeklyNote.classList.toggle("hidden", period !== "weekly");
  if (period === "weekly") updateResetTimer();

  const list = lb[period][sort];
  if (list === null || list === undefined) {
    elLeadersList.innerHTML = `<div class="lb-empty">${esc(lbError[period] || "Завантаження...")}</div>`;
    return;
  }
  if (!list.length) {
    elLeadersList.innerHTML = `<div class="lb-empty">Поки що нікого. Зіграй першим! 🎮</div>`;
    return;
  }

  const hint = lbNeighbor[period]?.[sort] || null;
  const elRivalBanner = document.getElementById("lb-rival-banner");
  if (elRivalBanner) {
    if (hint && hint.mode === "catch_up") {
      const unit = sort === "best_score" ? "очок" : sort === "level" ? "XP" : "монет";
      const targetName = esc(hint.targetPlayer?.first_name || "сусіда");
      elRivalBanner.classList.remove("hidden");
      elRivalBanner.innerHTML = hint.diff > 0
        ? `🎯 До обгону <b>${targetName}</b> не вистачає <b>+${Number(hint.diff).toLocaleString("uk-UA")}</b> ${unit}!`
        : `⚔️ У тебе та <b>${targetName}</b> порівну ${unit} — ще <b>+1</b> для обгону!`;
    } else if (hint && hint.mode === "lead_ahead") {
      const unit = sort === "best_score" ? "очок" : sort === "level" ? "XP" : "монет";
      elRivalBanner.classList.remove("hidden");
      elRivalBanner.innerHTML = `👑 Ти на 1-му місці! Відрив від найближчого переслідувача: <b>+${Number(hint.diff).toLocaleString("uk-UA")}</b> ${unit}`;
    } else {
      elRivalBanner.classList.add("hidden");
      elRivalBanner.innerHTML = "";
    }
  }

  const targetId = hint && hint.mode === "catch_up" ? Number(hint.targetPlayer?.telegram_id) : null;
  const rowsHtml = list.map((item, idx) => {
    const isMe = myTelegramId && Number(item.telegram_id) === myTelegramId;
    const isTargetAbove = !!(targetId && Number(item.telegram_id) === targetId);
    return leaderRowHtml(idx + 1, item, isMe, false, isTargetAbove);
  }).join("");

  const amIInList = myTelegramId && list.some((item) => Number(item.telegram_id) === myTelegramId);
  let pinnedHtml = "";
  const my = lbRank[period][sort];
  if (!amIInList && my && my.rank) {
    const mine = {
      first_name: playerState.firstName,
      username: playerState.username,
      coins: my.coins ?? (period === "all" ? playerState.coins : null),
      best_score: my.best_score ?? (period === "all" ? playerState.bestScore : null),
      level: period === "all" ? playerState.level : null,
    };
    pinnedHtml = leaderRowHtml(my.rank, mine, true, true);
  }
  elLeadersList.innerHTML = rowsHtml + pinnedHtml;
}

function openProfile(username) {
  if (!username) return;
  const url = `https://t.me/${encodeURIComponent(username)}`;
  haptic("selection");
  try {
    if (tg?.openTelegramLink) { tg.openTelegramLink(url); return; }
  } catch (_) {}
  window.open(url, "_blank");
}
elLeadersList.addEventListener("click", (e) => {
  const el = e.target.closest("[data-username]");
  if (el) openProfile(el.dataset.username);
});

async function fetchLeaders(period, sort) {
  const res = await callFlightApi({ action: "leaders", sortBy: sort, period, limit: LB_LIMIT });
  if (!res) return;
  if (period === "weekly" && res.period !== "weekly") throw new Error("weekly_unsupported");
  if (Array.isArray(res.leaders)) {
    lb[period][sort] = res.leaders;
    lbRank[period][sort] = res.yourRank || null;
    lbNeighbor[period][sort] = res.neighborHint || null;
    lbError[period] = "";
  }
}

async function refreshLeaderboards(period = activeLeaderPeriod) {
  if (!tg?.initData) {
    lbError[period] = "Відкрий гру в Telegram, щоб побачити таблицю лідерів";
    renderLeaders();
    return;
  }
  try {
    if (period === "weekly") {
      await Promise.all([fetchLeaders(period, "coins"), fetchLeaders(period, "best_score")]);
    } else {
      await Promise.all([fetchLeaders(period, "coins"), fetchLeaders(period, "best_score"), fetchLeaders(period, "level")]);
    }
  } catch (err) {
    console.error("Leaderboard refresh failed:", err);
    if (lb[period].coins === null) {
      lbError[period] = err.message === "weekly_unsupported"
        ? "Тижнева таблиця ще не підключена на сервері"
        : `Не вдалося завантажити таблицю: ${err.message}`;
    }
  }
  renderLeaders();
}

function setLeaderPeriod(period) {
  activeLeaderPeriod = period;
  periodBtns.forEach((b) => b.classList.toggle("active", b.dataset.period === period));
  const levelBtn = document.querySelector('.lb-chip[data-sort="level"]');
  if (levelBtn) levelBtn.classList.toggle("hidden", period === "weekly");
  if (period === "weekly" && activeLeaderSort === "level") setLeaderSort("coins");
  renderLeaders();
  refreshLeaderboards(period);
}
function setLeaderSort(sort) {
  activeLeaderSort = sort;
  sortBtns.forEach((b) => b.classList.toggle("active", b.dataset.sort === sort));
  renderLeaders();
}
periodBtns.forEach((b) => b.addEventListener("click", () => setLeaderPeriod(b.dataset.period)));
sortBtns.forEach((b) => b.addEventListener("click", () => setLeaderSort(b.dataset.sort)));

async function syncAndFlush() {
  if (!tg?.initData) {
    elStartStatus.textContent = "Локальний режим (відкрий у Telegram для бази)";
    renderLeaders();
    return;
  }

  const myToken = nextPlayerPatchToken();

  elStartStatus.textContent = "Синхронізація з базою...";
  try {
    if (playerState.pendingCoins > 0) {
      const toSend = playerState.pendingCoins;
      const resData = await callFlightApi({
        action: "collect",
        coinsEarned: toSend,
        score: playerState.bestScore,
        runScore: playerState.pendingRunScore,
      });
      if (resData?.player) {
        playerState.pendingCoins = 0;
        playerState.pendingRunScore = 0;
        if (myToken === playerPatchToken) {
          applyPlayerPatch(resData.player);
        } else {
          playerState.coins = resData.player.coins ?? playerState.coins;
          playerState.bestScore = Math.max(playerState.bestScore, resData.player.best_score ?? 0);
          persistLocal();
        }
        if (Array.isArray(resData.leaders)) lb.all.coins = resData.leaders;
      }
    } else {
      const resData = await callFlightApi({ action: "sync" });
      if (resData?.player) {
        const dbCoins = resData.player.coins ?? 0;
        playerState.coins = Math.max(playerState.coins, dbCoins);
        if (myToken === playerPatchToken) {
          applyPlayerPatch(resData.player);
        } else {
          playerState.bestScore = Math.max(playerState.bestScore, resData.player.best_score ?? 0);
          persistLocal();
        }
        if (Array.isArray(resData.leaders)) lb.all.coins = resData.leaders;
      }
    }
    persistLocal();
    updateUI();
    renderInventory();
    renderMaps();
    await refreshLeaderboards();
    elStartStatus.textContent = "Баланс синхронізовано ✅";
  } catch (err) {
    console.error(err);
    elStartStatus.textContent = `Офлайн/помилка: ${err.message}`;
  }
}

async function saveRunResult(coinsEarned, runScore) {
  playerState.coins += coinsEarned;
  playerState.pendingCoins += coinsEarned;
  playerState.pendingRunScore = Math.max(playerState.pendingRunScore, runScore);
  if (runScore > playerState.bestScore) {
    playerState.bestScore = runScore;
  }
  persistLocal();
  updateUI();

  elEndTotalCoins.textContent = playerState.coins;
  elEndBest.textContent = playerState.bestScore;

  if (!tg?.initData) {
    elSaveMsg.textContent = "Збережено локально на пристрої";
    return;
  }

  const myToken = nextPlayerPatchToken();

  elSaveMsg.textContent = "Зберігаємо монети в базу...";
  try {
    const resData = await callFlightApi({
      action: "collect",
      coinsEarned: playerState.pendingCoins,
      score: playerState.bestScore,
      runScore: playerState.pendingRunScore,
    });
    if (resData?.player) {
      playerState.pendingCoins = 0;
      playerState.pendingRunScore = 0;
      if (myToken === playerPatchToken) {
        applyPlayerPatch(resData.player);
      } else {
        playerState.coins = resData.player.coins ?? playerState.coins;
        playerState.bestScore = Math.max(playerState.bestScore, resData.player.best_score ?? 0);
        persistLocal();
      }
      if (Array.isArray(resData.leaders)) lb.all.coins = resData.leaders;
      persistLocal();
      updateUI();
      elEndTotalCoins.textContent = playerState.coins;
      elEndBest.textContent = playerState.bestScore;
      elSaveMsg.textContent = "Монети збережено в базі! ✅";
      refreshLeaderboards();
    }
  } catch (err) {
    console.error(err);
    elSaveMsg.textContent = `Не вдалося відправити: ${err.message}`;
  }
}

/* ---------------- Щоденні завдання ---------------- */
const QUEST_POOL = [
  { id: "meters", icon: "🚀", label: "Пролетіти {t} м", t: [100, 200, 300], r: 10 },
  { id: "coins",  icon: "🪙", label: "Зібрати {t} монет", t: [20, 30, 40], r: 10 },
  { id: "run",    icon: "🏁", label: "Набрати {t} очок за один забіг", t: [10, 20, 30], r: 15 },
  { id: "near",   icon: "😮", label: "Зробити {t} «Майже!»", t: [2, 3, 5], r: 10 },
  { id: "runs",   icon: "🎮", label: "Зіграти {t} забігів", t: [3, 5, 7], r: 8 },
];
const QUEST_BONUS = 15;
const QUEST_KEY = `cf_quests_${userIdKey}`;
const questDay = () => Math.floor(Date.now() / 86400000);
let questCache = { day: -1, list: [] };
function dailyQuestList(day) {
  let s = (day * 2654435761) % 4294967296;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pool = [...QUEST_POOL];
  return [0, 1, 2].map(() => {
    const q = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    return { ...q, target: q.t[Math.floor(rnd() * q.t.length)] };
  });
}
function freshQuests() { return { day: questDay(), progress: {}, claimed: {}, bonus: false }; }
let quests = (() => {
  try { const s = JSON.parse(localStorage.getItem(QUEST_KEY) || "null"); if (s && s.day === questDay()) return s; } catch (_) {}
  return freshQuests();
})();
function saveQuests() { try { localStorage.setItem(QUEST_KEY, JSON.stringify(quests)); } catch (_) {} }
function questList() {
  const d = questDay();
  if (quests.day !== d) { quests = freshQuests(); saveQuests(); }
  if (questCache.day !== d) questCache = { day: d, list: dailyQuestList(d) };
  return questCache.list;
}
function questProgress(id, val, isMax) {
  const q = questList().find((x) => x.id === id);
  if (!q) return;
  const before = quests.progress[id] || 0;
  const after = isMax ? Math.max(before, val) : before + val;
  quests.progress[id] = after;
  if (before < q.target && after >= q.target) {
    spawnCoinFeedback(W / 2, H * 0.45, "✅ Завдання виконано!");
    sfxCaseWin();
    haptic("notification", "success");
    updateQuestDot();
  }
}
function questClaimable() {
  const list = questList();
  const any = list.some((q) => (quests.progress[q.id] || 0) >= q.target && !quests.claimed[q.id]);
  return any || (!quests.bonus && list.every((q) => quests.claimed[q.id]));
}
function updateQuestDot() { document.getElementById("quest-dot").classList.toggle("on", questClaimable()); }

const questsScreen = document.getElementById("quests-screen");
const elQuestsList = document.getElementById("quests-list");
function renderQuests() {
  const list = questList();
  const rows = list.map((q) => {
    const p = Math.min(q.target, Math.floor(quests.progress[q.id] || 0));
    const ok = p >= q.target, got = quests.claimed[q.id];
    return `<div class="quest-row">
      <div class="quest-top"><span class="quest-ico">${q.icon}</span><span>${q.label.replace("{t}", q.target)}</span></div>
      <div class="quest-bar"><i style="width:${(p / q.target) * 100}%"></i></div>
      <div class="quest-bottom"><span>${p}/${q.target}</span>${
        got ? `<span class="quest-done">✅ Отримано</span>`
        : ok ? `<button class="quest-claim" data-claim="${q.id}">Забрати +${q.r} 🪙</button>`
        : `<span>Нагорода: ${q.r} 🪙</span>`}</div>
    </div>`;
  }).join("");
  const all = list.every((q) => quests.claimed[q.id]);
  const bonus = `<div class="quest-row"><div class="quest-top"><span class="quest-ico">🎁</span><span>Усі три завдання</span></div>
    <div class="quest-bottom" style="margin-top:8px"><span>Бонус: ${QUEST_BONUS} 🪙</span>${
      quests.bonus ? `<span class="quest-done">✅ Отримано</span>`
      : all ? `<button class="quest-claim" data-bonus="1">Забрати +${QUEST_BONUS} 🪙</button>` : `<span>🔒</span>`}</div></div>`;
  elQuestsList.innerHTML = rows + bonus +
    `<div class="quest-note">Нові завдання через <b>${formatCountdown((quests.day + 1) * 86400000 - Date.now())}</b></div>`;
}
elQuestsList.addEventListener("click", (e) => {
  const b = e.target.closest("[data-claim],[data-bonus]");
  if (!b) return;
  const list = questList();
  let reward = 0;
  if (b.dataset.claim) {
    const q = list.find((x) => x.id === b.dataset.claim);
    if (q && !quests.claimed[q.id] && (quests.progress[q.id] || 0) >= q.target) { quests.claimed[q.id] = true; reward = q.r; }
  } else if (!quests.bonus && list.every((q) => quests.claimed[q.id])) { quests.bonus = true; reward = QUEST_BONUS; }
  if (!reward) return;
  playerState.coins += reward;
  playerState.pendingCoins += reward;
  addXp("quest");
  persistLocal(); saveQuests(); updateUI(); renderQuests(); updateQuestDot();
  sfxCoin(); haptic("notification", "success");
  syncAndFlush();
});
document.addEventListener("visibilitychange", saveQuests);
updateQuestDot();

const shopScreen = document.getElementById("shop-screen");
const leadersScreen = document.getElementById("leaders-screen");
const mapsScreen = document.getElementById("maps-screen");
const navButtons = document.querySelectorAll(".nav-btn");

let activeTab = "play";
function switchTab(tab) {
  activeTab = tab;
  navButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  shopScreen.classList.toggle("active", tab === "shop");
  leadersScreen.classList.toggle("active", tab === "leaders");
  questsScreen.classList.toggle("active", tab === "quests");
  mapsScreen.classList.toggle("active", tab === "maps");
  if (tab === "quests") renderQuests();

  if (tab === "shop") {
    renderInventory();
  }
  if (tab === "maps") {
    renderMaps();
  }
  if (tab === "leaders") {
    renderLeaders();
    refreshLeaderboards();
  }
}

navButtons.forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const viewport = document.getElementById("viewport");

const startScreen = document.getElementById("start-screen");
const gameoverScreen = document.getElementById("gameover-screen");
const startBtn = document.getElementById("start-btn");
const restartBtn = document.getElementById("restart-btn");
const continueBtn = document.getElementById("continue-btn");

const CONTINUE_COST = 50;
let continueUsedThisRun = false;

var qualityDpr = 1.15, fxLow = false, cachesReady = false, cacheKey = "";
var perfAvg = 16, perfBad = 0, qualityLevel = 2;
let W = 0, H = 0, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, qualityDpr);
  W = viewport.clientWidth || window.innerWidth;
  H = viewport.clientHeight || window.innerHeight;
  const key = `${W}x${H}@${dpr}`;
  if (key !== cacheKey) {
    cacheKey = key;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (cachesReady) buildCaches();
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);
resize();

const stars = Array.from({ length: 55 }, () => ({
  x: Math.random(),
  y: Math.random() * 0.65,
  r: 0.8 + Math.random() * 1.8,
  a: 0.3 + Math.random() * 0.7,
}));

const snowflakes = Array.from({ length: 65 }, () => ({
  x: Math.random() * 1200,
  y: Math.random() * 900,
  r: 1.5 + Math.random() * 3,
  speedY: 35 + Math.random() * 55,
  speedX: -15 + Math.random() * 30,
}));

const stormFlakes = Array.from({ length: 110 }, () => ({
  x: Math.random() * 1200,
  y: Math.random() * 900,
  len: 8 + Math.random() * 14,
  speedY: 240 + Math.random() * 200,
  speedX: -(280 + Math.random() * 220),
  a: 0.35 + Math.random() * 0.45,
}));

let lastGapY = H * 0.48;
const bird = { x: 100, y: 200, vy: 0, radius: 22 };
let pipes = [];
let coins = [];
let bonusStars = [];
let giftBoxes = [];
let lastTime = 0;
let frameRequestId = null;
let spawnTimer = 0;

const GRAVITY = 1050;
const JUMP_VEL = -380;
const PIPE_WIDTH = 66;
const SPAWN_INTERVAL = 1.95;

const DIFFICULTY_RAMP_SCORE = 30;
const PIPE_SPEED_BASE = 185;
const PIPE_SPEED_MAX = 265;
const PIPE_GAP_BASE = 225;
const PIPE_GAP_MIN = 155;

const MOVING_PIPES_START_SCORE = 15;
const MOVING_PIPE_CHANCE = 0.4;

const FOG_RAMP_SCORE = 40;
const FOG_MIN_RADIUS = 230;

const BONUS_STAR_CHANCE = 0.12;
const BONUS_MULTIPLIER_DURATION = 8;

const SHIELD_CHANCE = 0.07;
const SHIELD_DURATION = 5;
let shields = [];
let shieldActive = false;
let shieldTimeLeft = 0;

/* ---------------- Boss system: Santa, Snow Golem, Deer Shaman ---------------- */
// Цикл босів: Санта(25) → Голем(+10=35) → Олень(+15=50) → знову Санта(+60=110) → ...
const BOSS_CYCLE = [
  { type: "santa", offset: 0 },
  { type: "golem", offset: 10 },
  { type: "deer", offset: 15 },
];
const BOSS_CYCLE_LENGTH = 60; // крок між повтореннями циклу
const BOSS_FIRST_SCORE = 25;

const BOSS_REWARD = 15;
const GIFT = 42;
let boss = null;
let bossQueue = []; // черга наступних порогів очок для босів цього циклу

function buildBossQueueFromCycleIndex(cycleStart) {
  return BOSS_CYCLE.map((b) => ({ type: b.type, score: cycleStart + b.offset }));
}
// Перший цикл стартує так, що перший бос (Санта) буде рівно на BOSS_FIRST_SCORE
let bossCycleStart = BOSS_FIRST_SCORE - BOSS_CYCLE[0].offset;
bossQueue = buildBossQueueFromCycleIndex(bossCycleStart);

function nextBossThreshold() {
  return bossQueue.length ? bossQueue[0].score : Infinity;
}
function popNextBossType() {
  const next = bossQueue.shift();
  if (!bossQueue.length) {
    bossCycleStart += BOSS_CYCLE_LENGTH;
    bossQueue = buildBossQueueFromCycleIndex(bossCycleStart);
  }
  return next ? next.type : "santa";
}
function resetBossQueue() {
  bossCycleStart = BOSS_FIRST_SCORE - BOSS_CYCLE[0].offset;
  bossQueue = buildBossQueueFromCycleIndex(bossCycleStart);
}

const BOSS_META = {
  santa:  { name: "Санта", icon: "🎅", introText: "🎅 Санта летить!" },
  golem:  { name: "Сніговий Голем", icon: "⛄", introText: "⛄ Сніговий Голем прокинувся!" },
  deer:   { name: "Олень-шаман", icon: "🦌", introText: "🦌 Олень-шаман насилає чари!" },
};

/* ---------------- Random events ---------------- */
const EVENTS = [
  { id: "slowmo",  title: "🐌 Слоумо",   desc: "Уся гра пішла в сповільнену зйомку",          timeScale: 0.55 },
  { id: "flea",    title: "🦟 Блоха",    desc: "Ти став крихітним, як блоха",                   birdScale: 0.5 },
  { id: "moon",    title: "🌙 Місяць",   desc: "Місячна гравітація: стрибки вищі й плавніші",  gravityScale: 0.5 },
  { id: "heavy",   title: "🪨 Важкий день", desc: "Гравітація сильніша, зате монети x2",        gravityScale: 1.4, coinMult: 2 },
  { id: "gold",    title: "💰 Золота лихоманка", desc: "Монети сиплються дощем і дають x2",     coinRain: true, coinMult: 2 },
  { id: "magnet",  title: "🧲 Магніт",   desc: "Монети самі летять до тебе",                    magnet: true },
  { id: "fog",     title: "🌫️ Туман",    desc: "Майже нічого не видно, зате монети x2",        fog: true, coinMult: 2 },
  { id: "giant",   title: "🐘 Гігант",   desc: "Ти величезний: складно, зате монети x2",       birdScale: 1.45, coinMult: 2 },
  { id: "wind",    title: "🌪️ Вітер",    desc: "Різкі пориви збивають з курсу, монети x2",     wind: true, coinMult: 2 },
  { id: "miracle", title: "🎄 Різдвяне диво", desc: "Щит на 10 секунд: лети крізь усе",         shield: 10 },
  { id: "mirror",   title: "🪞 Дзеркало",      desc: "Світ став чорно-білим: видно лише контури",       mono: true, coinMult: 2 },
  { id: "snowwind", title: "❄️ Зимовий вітер", desc: "Сніжки летять горизонтально й збивають з курсу",  snowWind: true, coinMult: 2 },
  { id: "giftboom", title: "🎁 Подарунковий бум", desc: "Частіше з’являються x2-зірки, щити та коробки з монетами", giftBoom: true, coinMult: 2 },
  { id: "blizzard", title: "🌪️ Хурделиця", desc: "Сильні пориви хурделиці підкидають і зносить з траєкторії", blizzard: true, coinMult: 2 },
  { id: "fireworks", title: "🎆 Феєрверк / Салют", desc: "У небі вибухають вогні й розкидають монети та зірочки", fireworks: true, coinMult: 2 },
  { id: "invert",    title: "🔄 Інверсія / Перевертиш", desc: "Візуальна інверсія світу на кілька секунд — лови момент!", invert: true, coinMult: 2 },
  { id: "santa_rain", title: "🎁 Дощ подарунків Санти", desc: "Зверху летять великі коробки з монетами, щитом і x2", santaRain: true, coinMult: 2 },
];
const EVENT_DURATION = 10;
const EVENT_MIN_GAP = 12;
const EVENT_MAX_GAP = 22;
const BIRD_BASE_RADIUS = 22;
let activeEvent = null, eventTimeLeft = 0, eventCooldown = 12;
let timeScale = 1, birdScale = 1, birdScaleTarget = 1;
let windTimer = 0, rainTimer = 0, lastEventId = null;
let windFlakes = [], flakeTimer = 0;
let fireworks = [], fireworkTimer = 0, fireworkFlash = 0;
let santaRainTimer = 0;

function coinMul() { return coinMultiplier * (activeEvent?.coinMult || 1); }
function fogScore() {
  if (boss) return 0;
  return activeEvent?.fog ? Math.max(score, FOG_RAMP_SCORE) : score;
}
function pickEvent() {
  const pool = EVENTS.filter((e) => e.id !== lastEventId);
  return pool[Math.floor(Math.random() * pool.length)];
}
const elEventPill = document.getElementById("event-pill");
const elEventBanner = document.getElementById("event-banner");

function startEvent(ev) {
  activeEvent = ev;
  eventTimeLeft = EVENT_DURATION;
  timeScale = ev.timeScale || 1;
  birdScaleTarget = ev.birdScale || 1;
  lastEventId = ev.id;
  windTimer = 0.8;
  rainTimer = 0;
  windFlakes = [];
  flakeTimer = 0;
  fireworks = [];
  fireworkTimer = 0.15;
  fireworkFlash = 0;
  santaRainTimer = 0.4;
  if (ev.shield) { shieldActive = true; shieldTimeLeft = ev.shield; }
  document.getElementById("eb-title").textContent = `⚡ ПОДІЯ: ${ev.title}`;
  document.getElementById("eb-desc").textContent = ev.desc;
  elEventBanner.classList.remove("show");
  void elEventBanner.offsetWidth;
  elEventBanner.classList.add("show");
  elEventPill.classList.add("active");
  sfxCaseWin();
  haptic("notification", "warning");
}
function endEvent() {
  activeEvent = null;
  timeScale = 1;
  windFlakes = [];
  fireworks = [];
  fireworkFlash = 0;
  birdScaleTarget = 1;
  elEventPill.classList.remove("active");
  elEventBanner.classList.remove("show");
  eventCooldown = EVENT_MIN_GAP + Math.random() * (EVENT_MAX_GAP - EVENT_MIN_GAP);
}
function resetEvents() {
  endEvent();
  birdScale = 1;
  bird.radius = BIRD_BASE_RADIUS;
  eventCooldown = 10 + Math.random() * 6;
}
function updateEvents(realDt) {
  if (activeEvent) {
    eventTimeLeft -= realDt;
    setTxt(elEventPill, `${activeEvent.title}${activeEvent.coinMult ? ` · x${activeEvent.coinMult}🪙` : ""}: ${Math.max(0, Math.ceil(eventTimeLeft))}с`);
    if (eventTimeLeft <= 0) endEvent();
  } else if (!boss) {
    eventCooldown -= realDt;
    if (eventCooldown <= 0) startEvent(pickEvent());
  }
  birdScale += (birdScaleTarget - birdScale) * Math.min(1, realDt * 6);
  bird.radius = BIRD_BASE_RADIUS * birdScale;
}

function updateFireworks(dt) {
  fireworkFlash = Math.max(0, fireworkFlash - dt * 2.4);
  fireworkTimer -= dt;
  const palette = ["250, 204, 21", "244, 114, 182", "56, 189, 248", "74, 222, 128", "251, 146, 60"];

  if (fireworkTimer <= 0) {
    fireworkTimer = 0.65 + Math.random() * 0.45;
    const fx = W * (0.25 + Math.random() * 0.65);
    const fy = H * (0.14 + Math.random() * 0.28);
    const rgb = palette[Math.floor(Math.random() * palette.length)];
    fireworkFlash = Math.min(0.22, fireworkFlash + 0.12);
    playTone(420 + Math.random() * 260, 0.16, "triangle", 0.12, 880);

    for (let k = 0; k < 24; k++) {
      const ang = (Math.PI * 2 * k) / 24 + (Math.random() - 0.5) * 0.15;
      const spd = 75 + Math.random() * 145;
      const life = 0.65 + Math.random() * 0.45;
      fireworks.push({
        x: fx, y: fy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life, maxLife: life,
        rgb,
      });
    }

    if (Math.random() < 0.65) {
      coins.push({
        x: fx,
        y: fy,
        r: 15,
        collected: false,
        pulse: Math.random() * Math.PI * 2,
      });
    } else if (!bonusStars.some((b) => !b.collected)) {
      bonusStars.push({
        x: fx,
        y: fy,
        r: 15,
        collected: false,
        pulse: Math.random() * Math.PI * 2,
      });
    }
  }

  if (fireworkFlash > 0.005) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 248, 220, ${fireworkFlash})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  ctx.save();
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const sp = fireworks[i];
    sp.life -= dt;
    if (sp.life <= 0) { fireworks.splice(i, 1); continue; }
    sp.vy += 120 * dt;
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    const a = Math.max(0, sp.life / sp.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = `rgb(${sp.rgb})`;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 2.5 + 1.5 * a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function updateSantaRain(dt) {
  santaRainTimer -= dt;
  if (santaRainTimer <= 0 && giftBoxes.length < 4) {
    santaRainTimer = 2.1 + Math.random() * 0.9;
    giftBoxes.push({
      x: W * (0.35 + Math.random() * 0.58),
      y: 26,
      vy: 95 + Math.random() * 45,
      r: 20,
      collected: false,
      pulse: Math.random() * Math.PI * 2,
      santaDrop: true,
    });
  }
}

function updateWindFlakes(dt) {
  flakeTimer -= dt;
  if (flakeTimer <= 0) {
    flakeTimer = 0.22;
    windFlakes.push({ x: W + 20, y: 40 + Math.random() * (H - 120), vx: -(380 + Math.random() * 220), r: 4 + Math.random() * 4 });
  }
  ctx.save();
  ctx.lineCap = "round";
  for (let i = windFlakes.length - 1; i >= 0; i--) {
    const f = windFlakes[i];
    f.x += f.vx * dt;
    if (f.x < -60) { windFlakes.splice(i, 1); continue; }
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = f.r;
    ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + 34, f.y); ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    if (Math.hypot(bird.x - f.x, bird.y - f.y) < bird.radius * 0.8 + f.r) {
      bird.vy += (f.y < bird.y ? 1 : -1) * 150;
      spawnCoinFeedback(bird.x + 30, bird.y, "❄️");
      haptic("impact", "light");
      windFlakes.splice(i, 1);
    }
  }
  ctx.restore();
}

function difficultyT(forScore) {
  return Math.max(0, Math.min(1, forScore / DIFFICULTY_RAMP_SCORE));
}
function currentPipeSpeed(forScore) {
  const t = difficultyT(forScore);
  return PIPE_SPEED_BASE + t * (PIPE_SPEED_MAX - PIPE_SPEED_BASE);
}
function currentPipeGap(forScore) {
  const t = difficultyT(forScore);
  return PIPE_GAP_BASE - t * (PIPE_GAP_BASE - PIPE_GAP_MIN);
}
function currentFogRadius(forScore) {
  const t = Math.max(0, Math.min(1, forScore / FOG_RAMP_SCORE));
  const maxRadius = W * 1.15;
  return maxRadius - t * (maxRadius - FOG_MIN_RADIUS);
}

let coinMultiplier = 1;
let multiplierTimeLeft = 0;

const NEAR_MISS_CLEARANCE = 12;

let particles = [];
let trailAcc = 0;
let birdDead = false;
let gameOverTimer = null;
const GAME_OVER_DELAY_MS = 950;
let bgScroll = 0;
let stormLevel = 0;
let auroraLevel = 0;
const STORM_SCORE = 20;
const AURORA_SCORE = 40;

let countdownLeft = 0;
let lastCountNum = 0;
let runStartBest = 0;
let recordBroken = false;

function recordConfetti() {
  const cols = ["253,224,71", "244,114,182", "56,189,248", "74,222,128", "251,146,60"];
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 120 + Math.random() * 260;
    const life = 1 + Math.random() * 0.8;
    particles.push({
      x: W / 2, y: H * 0.2,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
      gravity: 420, life, maxLife: life,
      r: 2.5 + Math.random() * 2.5, rgb: cols[i % cols.length],
    });
  }
}

function addScore(n = 1) {
  score += n;
  elLiveScore.textContent = String(score);
  if (elLiveScore.animate) {
    elLiveScore.animate([
      { transform: "translateX(-50%) scale(1)" },
      { transform: "translateX(-50%) scale(1.45)", offset: 0.35 },
      { transform: "translateX(-50%) scale(1)" },
    ], { duration: 280, easing: "ease-out" });
  }
  if (!recordBroken && runStartBest > 0 && score > runStartBest) {
    recordBroken = true;
    elLiveScore.classList.add("record");
    spawnCoinFeedback(W / 2, H * 0.28, "🏆 Новий рекорд!");
    recordConfetti();
    sfxCaseWin();
    haptic("notification", "success");
  }
}

function resetGame() {
  resize();
  score = 0;
  runCoins = 0;
  runStartPerfMs = performance.now();
  elLiveScore.textContent = "0";
  elLiveScore.classList.remove("bump", "record");
  runStartBest = playerState.bestScore;
  recordBroken = false;
  boss = null;
  resetBossQueue();
  resetEvents();
  activeEvent = null;
  eventTimeLeft = 0;
  eventCooldown = 10 + Math.random() * 6;
  timeScale = 1;
  birdScale = 1;
  birdScaleTarget = 1;
  bird.radius = BIRD_BASE_RADIUS;
  windTimer = 0;
  rainTimer = 0;
  windFlakes = [];
  flakeTimer = 0;
  fireworks = [];
  fireworkTimer = 0;
  fireworkFlash = 0;
  santaRainTimer = 0;
  lastEventId = null;
  if (elEventPill) elEventPill.classList.remove("active");
  if (elEventBanner) elEventBanner.classList.remove("show");
  countdownLeft = 3;
  lastCountNum = 0;
  bird.x = Math.min(120, W * 0.26);
  bird.y = H * 0.45;
  bird.vy = JUMP_VEL * 0.75;
  pipes = [];
  coins = [];
  bonusStars = [];
  giftBoxes = [];
  shields = [];
  floatTexts = [];
  coinBursts = [];
  particles = [];
  trailAcc = 0;
  birdDead = false;
  clearTimeout(gameOverTimer);
  spawnTimer = 0.5;
  lastGapY = H * 0.48;
  coinMultiplier = 1;
  multiplierTimeLeft = 0;
  elMultiplierPill.classList.remove("active");
  shieldActive = false;
  shieldTimeLeft = 0;
  elShieldPill.classList.remove("active");
  if (elFailReactionText) elFailReactionText.textContent = "";
  state = "countdown";
  continueUsedThisRun = false;
  updateUI();
  startScreen.classList.add("hidden");
  gameoverScreen.classList.add("hidden");
  addXp("run_start");
}

function flap() {
  if (settingsOpen || activeTab !== "play" || state !== "playing") return;
  bird.vy = JUMP_VEL;
  sfxJump();
  haptic("impact", "light");
}
function continueRun() {
  if (continueUsedThisRun) return;
  if (playerState.coins < CONTINUE_COST) {
    haptic("notification", "warning");
    return;
  }

  continueUsedThisRun = true;
  playerState.coins -= CONTINUE_COST;
  playerState.pendingCoins = Math.max(0, playerState.pendingCoins - CONTINUE_COST);
  persistLocal();
  updateUI();
  syncAndFlush();

  clearTimeout(gameOverTimer);
  gameoverScreen.classList.add("hidden");
  continueBtn.classList.add("hidden");

  // Воскрешаємо пташку в центрі екрана, не скидаючи забіг
  bird.x = Math.min(120, W * 0.26);
  bird.y = H * 0.45;
  bird.vy = JUMP_VEL * 0.6;
  birdDead = false;

  // Прибираємо перешкоди надто близько до гравця, щоб одразу не вмерти знову
  pipes = pipes.filter((p) => p.x > bird.x + 160);
  if (boss) {
    if (boss.kind === "golem") boss.snowballs = boss.snowballs.filter((s) => s.x > bird.x + 160);
    else if (boss.kind === "santa") boss.gifts = boss.gifts.filter((g) => g.x > bird.x + 160);
    else if (boss.kind === "deer") boss = null; // крижану стіну безпечно просто прибрати
  }

  shieldActive = true;
  shieldTimeLeft = 2.5; // коротка недоторканність після воскресіння
  elShieldPill.classList.add("active");

  state = "playing";
  runStartPerfMs = performance.now();
  spawnTimer = 0.4;

  sfxCaseWin();
  haptic("notification", "success");
}

continueBtn.addEventListener("click", continueRun);

function spawnPipeAndCoin() {
  const gap = currentPipeGap(score);
  const margin = 110;
  const minCenter = margin + gap / 2;
  const maxCenter = H - 70 - gap / 2;
  const maxDelta = 140;

  let centerY = lastGapY + (Math.random() * 2 - 1) * maxDelta;
  centerY = Math.max(minCenter, Math.min(maxCenter, centerY));
  lastGapY = centerY;

  let osc = null;
  if (score >= MOVING_PIPES_START_SCORE && Math.random() < MOVING_PIPE_CHANCE) {
    const t = difficultyT(score);
    const amp = Math.min(55, (maxCenter - minCenter) * 0.22) * (0.6 + t * 0.6);
    const speed = 1.1 + t * 1.3;
    osc = { amp, speed, phase: Math.random() * Math.PI * 2, baseY: centerY, minCenter, maxCenter };
  }

  const x = W + 40;

  pipes.push({ x, gapY: centerY, gap, osc, passed: false, age: 0 });

  const hasActiveBonus = bonusStars.some((b) => !b.collected);
  const hasActiveShield = shields.some((s) => !s.collected);
  let spawnBonus = false;
  let spawnShield = false;
  const bonusChance = activeEvent?.giftBoom ? BONUS_STAR_CHANCE * 2.5 : BONUS_STAR_CHANCE;
  const shieldChance = activeEvent?.giftBoom ? SHIELD_CHANCE * 2.5 : SHIELD_CHANCE;
  if (!osc && !hasActiveBonus && Math.random() < bonusChance) {
    spawnBonus = true;
  } else if (!osc && !hasActiveShield && !shieldActive && Math.random() < shieldChance) {
    spawnShield = true;
  }
  if (activeEvent?.giftBoom && Math.random() < 0.45) {
    giftBoxes.push({
      x: x + PIPE_WIDTH + 95,
      y: Math.max(115, Math.min(H - 115, centerY + (Math.random() * 2 - 1) * 70)),
      r: 16,
      collected: false,
      pulse: Math.random() * Math.PI * 2,
    });
  }

  if (spawnBonus) {
    bonusStars.push({ x: x + PIPE_WIDTH / 2, y: centerY, r: 15, collected: false, pulse: Math.random() * Math.PI * 2 });
  } else if (spawnShield) {
    shields.push({ x: x + PIPE_WIDTH / 2, y: centerY, r: 15, collected: false, pulse: Math.random() * Math.PI * 2 });
  }

  const inGap = !osc && !spawnBonus && !spawnShield && Math.random() < 0.65;
  coins.push({
    x: inGap ? x + PIPE_WIDTH / 2 : x + PIPE_WIDTH + 95,
    y: inGap
      ? centerY + (Math.random() * 2 - 1) * 40
      : Math.max(110, Math.min(H - 110, centerY + (Math.random() * 2 - 1) * 85)),
    r: 15,
    collected: false,
    pulse: Math.random() * Math.PI * 2,
  });
}

function triggerGameOver() {
  if (state === "gameover") return;
  state = "gameover";

  const durationSec = runStartPerfMs > 0 ? (performance.now() - runStartPerfMs) / 1000 : 0;
  const bestForReaction = Math.max(runStartBest, playerState.bestScore);
  const { phrase } = failReactions.onFail({
    score,
    bestScore: bestForReaction,
    durationSec
  });
  if (score > bestForReaction) {
    failReactions.resetStreak();
  }
  if (elFailReactionText) {
    elFailReactionText.textContent = phrase;
  }

  sfxCrash();
  haptic("notification", "error");
  elEndScore.textContent = score;
  elEndRunCoins.textContent = runCoins;
  endEvent();
  timeScale = 1;
  birdScaleTarget = 1;
  questProgress("run", score, true);
  achProgress("score_100", score, true);
  questProgress("runs", 1);
  saveQuests();
  elRecordBadge.classList.toggle("hidden", !(score > runStartBest && score > 0));
  elMultiplierPill.classList.remove("active");
  elShieldPill.classList.remove("active");
  birdDead = true;
  spawnDeathBurst();
  clearTimeout(gameOverTimer);
  gameOverTimer = setTimeout(() => {
    if (state === "gameover") {
      gameoverScreen.classList.remove("hidden");
      const canContinue = !continueUsedThisRun && playerState.coins >= CONTINUE_COST;
      continueBtn.classList.toggle("hidden", !canContinue);
    }
  }, GAME_OVER_DELAY_MS);
  saveRunResult(runCoins, score);
  addXp("score", score);
}

/* ---------------- Santa boss: gift wall with a gap ---------------- */
function spawnGiftWall(b) {
  const minC = 110 + BOSS_GAP / 2;
  const maxC = H - 70 - BOSS_GAP / 2;
  let cy = b.lastGap + (Math.random() * 2 - 1) * 160;
  cy = Math.max(minC, Math.min(maxC, cy));
  b.lastGap = cy;
  const wall = b.wave++;
  const top = cy - BOSS_GAP / 2;
  const bot = cy + BOSS_GAP / 2;
  const floor = H - 36;
  const add = (ty) => b.gifts.push({ x: b.x, y: b.y + 24, ty, wall, hue: b.gifts.length % 3 });
  for (let y = top - GIFT / 2; y >= GIFT / 2; y -= GIFT) add(y);
  for (let y = bot + GIFT / 2; y <= floor - GIFT / 2; y += GIFT) add(y);
}

function drawGift(g) {
  const s = GIFT, x = g.x - s / 2, y = g.y - s / 2;
  const cols = [["#ef4444", "#fde047"], ["#22c55e", "#f8fafc"], ["#3b82f6", "#fb7185"]][g.hue];
  ctx.fillStyle = cols[0];
  ctx.fillRect(x, y, s, s);
  ctx.fillStyle = cols[1];
  ctx.fillRect(g.x - 3, y, 6, s);
  ctx.fillRect(x, g.y - 3, s, 6);
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  ctx.fillRect(x, y + s - 5, s, 5);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, s - 2, s - 2);
}

function drawSanta(x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#8b5a2b";
  ctx.beginPath(); ctx.ellipse(-62, 2, 16, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-80, -8, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ef4444";
  ctx.beginPath(); ctx.arc(-87, -8, 3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#d6b98c"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-80, -14); ctx.lineTo(-84, -24); ctx.moveTo(-77, -14); ctx.lineTo(-73, -24); ctx.stroke();
  ctx.strokeStyle = "#fde047";
  ctx.beginPath(); ctx.moveTo(-48, 2); ctx.lineTo(-20, 6); ctx.stroke();
  ctx.fillStyle = "#b91c1c";
  ctx.beginPath(); ctx.roundRect(-24, -4, 52, 20, [4, 4, 12, 12]); ctx.fill();
  ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-28, 24); ctx.lineTo(30, 24); ctx.quadraticCurveTo(38, 24, 36, 14); ctx.stroke();
  ctx.fillStyle = "#dc2626";
  ctx.beginPath(); ctx.arc(2, -10, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fcd9b6";
  ctx.beginPath(); ctx.arc(2, -24, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(2, -19, 6, 0, Math.PI); ctx.fill();
  ctx.fillStyle = "#dc2626";
  ctx.beginPath(); ctx.moveTo(-5, -27); ctx.lineTo(9, -27); ctx.lineTo(8, -40); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(8, -40, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function updateSantaBoss(b, dt, speed) {
  b.t += dt;

  if (b.phase === "wait") {
    if (pipes.every((p) => p.x < W * 0.45)) b.phase = "in";
  } else if (b.phase === "in") {
    b.x -= 380 * dt;
    if (b.x <= W - 90) { b.x = W - 90; b.phase = "drop"; b.timer = 0.3; }
  } else if (b.phase === "drop") {
    b.timer -= dt;
    if (b.timer <= 0) {
      spawnGiftWall(b);
      playTone(300, 0.15, "triangle", 0.15, 520);
      haptic("impact", "medium");
      b.timer = BOSS_WAVE_INTERVAL;
      if (b.wave >= BOSS_WAVES) b.phase = "out";
    }
  } else {
    b.x += 260 * dt;
    b.y -= 90 * dt;
  }

  const hitR = bird.radius * 0.78;
  for (let i = b.gifts.length - 1; i >= 0; i--) {
    const g = b.gifts[i];
    g.x -= speed * dt;
    const dy = g.ty - g.y;
    g.y += Math.sign(dy) * Math.min(Math.abs(dy), 560 * dt);
    drawGift(g);

    const dx = Math.max(Math.abs(bird.x - g.x) - GIFT / 2, 0);
    const dyy = Math.max(Math.abs(bird.y - g.y) - GIFT / 2, 0);
    if (Math.hypot(dx, dyy) < hitR && !shieldActive) {
      triggerGameOver();
      return true;
    }
    if (!b.passed[g.wall] && g.x + GIFT / 2 < bird.x - hitR) {
      b.passed[g.wall] = true;
      addScore(1);
    }
    if (g.x < -GIFT) b.gifts.splice(i, 1);
  }

  if (b.phase === "out" && b.gifts.length === 0) {
    finishBoss(b);
  } else {
    drawSanta(b.x, b.y + Math.sin(b.t * 3) * 6);
  }
  return false;
}

/* ---------------- Snow Golem boss: throws arcing snowballs ---------------- */
function drawSnowGolem(x, y, throwT) {
  ctx.save();
  ctx.translate(x, y);
  const armSwing = Math.sin(throwT * 8) * 0.3;
  // body
  ctx.fillStyle = "#e5edf5";
  ctx.beginPath(); ctx.ellipse(0, 10, 30, 26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.6)"; ctx.lineWidth = 2; ctx.stroke();
  // head
  ctx.beginPath(); ctx.arc(0, -24, 19, 0, Math.PI * 2); ctx.fill();
  ctx.stroke();
  // eyes
  ctx.fillStyle = "#1e3a8a";
  ctx.beginPath(); ctx.arc(-7, -27, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(7, -27, 2.6, 0, Math.PI * 2); ctx.fill();
  // icy crown spikes
  ctx.fillStyle = "#bae6fd";
  for (let k = -1; k <= 1; k++) {
    ctx.beginPath();
    ctx.moveTo(k * 10 - 4, -40);
    ctx.lineTo(k * 10 + 4, -40);
    ctx.lineTo(k * 10, -52);
    ctx.closePath();
    ctx.fill();
  }
  // throwing arm (right)
  ctx.save();
  ctx.translate(26, -6);
  ctx.rotate(-0.6 + armSwing);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(-6, 0, 12, 30);
  ctx.restore();
  // left arm
  ctx.save();
  ctx.translate(-26, -6);
  ctx.rotate(0.3);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(-6, 0, 12, 26);
  ctx.restore();
  ctx.restore();
}

function spawnSnowball(b) {
  b.snowballs.push({
    x: b.x - 10,
    y: b.y,
    vx: -(300 + Math.random() * 60),
    r: 13,
  });
  playTone(260, 0.12, "triangle", 0.18, 180);
}

function updateGolemBoss(b, dt, speed) {
  b.t += dt;

  if (b.phase === "wait") {
    if (pipes.every((p) => p.x < W * 0.45)) b.phase = "in";
  } else if (b.phase === "in") {
    b.x -= 340 * dt;
    if (b.x <= W - 110) {
      b.x = W - 110;
      b.phase = "attack";
      b.timer = 0.6;
      b.bobBase = b.y;
    }
  } else if (b.phase === "attack") {
    // Голем рухається вгору-вниз, поки атакує
    b.y = b.bobBase + Math.sin(b.t * 1.8) * 90;
    b.y = Math.max(90, Math.min(H - 110, b.y));

    b.timer -= dt;
    if (b.timer <= 0) {
      spawnSnowball(b);
      haptic("impact", "medium");
      b.throws = (b.throws || 0) + 1;
      b.timer = 0.85;
      if (b.throws >= b.totalThrows) b.phase = "out";
    }
  } else {
    b.x += 240 * dt;
  }

  drawSnowGolem(b.x, b.y, b.t);

  const hitR = bird.radius * 0.8;
  for (let i = b.snowballs.length - 1; i >= 0; i--) {
    const s = b.snowballs[i];
    s.x += s.vx * dt;

    ctx.save();
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(148,163,184,0.7)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();

    if (!s.passed && s.x < bird.x - hitR) {
      s.passed = true;
      addScore(1);
    }
    if (Math.hypot(bird.x - s.x, bird.y - s.y) < hitR + s.r && !shieldActive) {
      triggerGameOver();
      return true;
    }
    if (s.x < -40) b.snowballs.splice(i, 1);
  }

  if (b.phase === "out" && b.snowballs.length === 0) {
    finishBoss(b);
  }
  return false;
}

/* ---------------- Deer Shaman boss: narrowing ice walls ---------------- */
function drawDeerShaman(x, y, t) {
  ctx.save();
  ctx.translate(x, y);
  const bob = Math.sin(t * 2.4) * 4;
  ctx.translate(0, bob);
  // body
  ctx.fillStyle = "#92400e";
  ctx.beginPath(); ctx.ellipse(0, 8, 22, 26, 0, 0, Math.PI * 2); ctx.fill();
  // head
  ctx.fillStyle = "#b45309";
  ctx.beginPath(); ctx.ellipse(0, -22, 14, 16, 0, 0, Math.PI * 2); ctx.fill();
  // antlers
  ctx.strokeStyle = "#78350f"; ctx.lineWidth = 3; ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 6, -34);
    ctx.lineTo(side * 18, -50);
    ctx.lineTo(side * 12, -46);
    ctx.moveTo(side * 18, -50);
    ctx.lineTo(side * 26, -44);
    ctx.stroke();
  }
  // glowing eyes
  const glow = 0.5 + 0.5 * Math.abs(Math.sin(t * 3));
  ctx.fillStyle = `rgba(165, 243, 252, ${0.6 + glow * 0.4})`;
  ctx.beginPath(); ctx.arc(-5, -22, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(5, -22, 2.6, 0, Math.PI * 2); ctx.fill();
  // staff
  ctx.strokeStyle = "#d6d3d1"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(20, -10); ctx.lineTo(20, 34); ctx.stroke();
  ctx.fillStyle = `rgba(165, 243, 252, ${0.5 + glow * 0.5})`;
  ctx.beginPath(); ctx.arc(20, -14, 6 + glow * 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawIceWall(x, topH, bottomY, bottomH) {
  ctx.save();
  const grad = ctx.createLinearGradient(x, 0, x + PIPE_WIDTH, 0);
  grad.addColorStop(0, "rgba(125, 211, 252, 0.55)");
  grad.addColorStop(0.5, "rgba(224, 242, 254, 0.85)");
  grad.addColorStop(1, "rgba(125, 211, 252, 0.55)");
  ctx.fillStyle = grad;
  if (topH > 0) ctx.fillRect(x, 0, PIPE_WIDTH, topH);
  if (bottomH > 0) ctx.fillRect(x, bottomY, PIPE_WIDTH, bottomH);
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ctx.lineWidth = 2;
  if (topH > 0) ctx.strokeRect(x + 1, 1, PIPE_WIDTH - 2, topH - 2);
  if (bottomH > 0) ctx.strokeRect(x + 1, bottomY + 1, PIPE_WIDTH - 2, bottomH - 2);
  ctx.restore();
}

function updateDeerBoss(b, dt, speed) {
  b.t += dt;

  if (b.phase === "wait") {
    if (pipes.every((p) => p.x < W * 0.45)) b.phase = "in";
  } else if (b.phase === "in") {
    b.x -= 330 * dt;
    if (b.x <= W - 100) { b.x = W - 100; b.phase = "narrow"; b.wallX = W + 40; b.gapNow = b.gapStart; }
  } else if (b.phase === "narrow") {
    b.wallX -= speed * dt;
    b.gapNow = Math.max(b.gapMin, b.gapNow - b.narrowRate * dt);
    if (b.wallX < bird.x - PIPE_WIDTH && !b.scored) {
      b.scored = true;
      addScore(1);
    }
    if (b.wallX < -PIPE_WIDTH) b.phase = "out";
  } else {
    b.x += 250 * dt;
  }

  drawDeerShaman(b.x, b.y, b.t);

  if (b.phase === "narrow") {
    const topH = b.centerY - b.gapNow / 2;
    const bottomY = b.centerY + b.gapNow / 2;
    const bottomH = H - 36 - bottomY;
    drawIceWall(b.wallX, topH, bottomY, bottomH);

    const hitR = bird.radius * 0.78;
    const inX = bird.x + hitR > b.wallX && bird.x - hitR < b.wallX + PIPE_WIDTH;
    if (inX && (bird.y - hitR < topH || bird.y + hitR > bottomY) && !shieldActive) {
      triggerGameOver();
      return true;
    }
  }

  if (b.phase === "out") {
    finishBoss(b);
  }
  return false;
}

function finishBoss(b) {
  const reward = BOSS_REWARD * coinMul();
  runCoins += reward;
  achProgress("boss_1", 1);
  addXp("boss");
  const meta = BOSS_META[b.kind] || BOSS_META.santa;
  spawnCoinFeedback(W / 2, H * 0.35, `${meta.icon} +${reward} 🪙`);
  sfxCaseWin();
  haptic("notification", "success");
  if (b.lastGap !== undefined) lastGapY = b.lastGap;
  spawnTimer = SPAWN_INTERVAL - 0.6;
  boss = null;
  updateUI();
}

function spawnBoss(kind) {
  const meta = BOSS_META[kind] || BOSS_META.santa;
  spawnCoinFeedback(W / 2, H * 0.3, meta.introText);
  haptic("notification", "warning");

  if (kind === "golem") {
    boss = {
      kind: "golem",
      phase: "wait",
      x: W + 150,
      y: H * 0.42,
      t: 0,
      timer: 0,
      throws: 0,
      totalThrows: 5,
      snowballs: [],
    };
  } else if (kind === "deer") {
    const minC = 110 + 140 / 2;
    const maxC = H - 70 - 140 / 2;
    const centerY = Math.max(minC, Math.min(maxC, lastGapY));
    boss = {
      kind: "deer",
      phase: "wait",
      x: W + 150,
      y: Math.max(90, centerY - 60),
      t: 0,
      centerY,
      gapStart: 260,
      gapMin: 120,
      narrowRate: 34,
      scored: false,
    };
  } else {
    boss = {
      kind: "santa",
      phase: "wait",
      x: W + 150,
      y: 64,
      wave: 0,
      timer: 0,
      t: 0,
      gifts: [],
      lastGap: H * 0.48,
      passed: {},
    };
  }
}

const BOSS_GAP = 205;
const BOSS_WAVES = 6;
const BOSS_WAVE_INTERVAL = 1.15;

function updateBoss(dt, speed) {
  if (!boss && score >= nextBossThreshold()) {
    const kind = popNextBossType();
    spawnBoss(kind);
  }
  const b = boss;
  if (!b) return;

  let ended = false;
  if (b.kind === "golem") ended = updateGolemBoss(b, dt, speed);
  else if (b.kind === "deer") ended = updateDeerBoss(b, dt, speed);
  else ended = updateSantaBoss(b, dt, speed);
  return ended;
}

/* ---------------- Garlands along the top, blinking to the music beat ---------------- */
const GARLAND_COLORS = ["#ef4444", "#22c55e", "#facc15", "#38bdf8"];
function drawGarland(time) {
  const seg = 84, sag = 12, n = Math.ceil(W / seg);
  const step = musicStarted ? melodyIndex : Math.floor(time / 700);
  ctx.strokeStyle = "#0b1220";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  for (let i = 0; i < n; i++) ctx.quadraticCurveTo(i * seg + seg / 2, 2 + sag * 2, (i + 1) * seg, 2);
  ctx.stroke();

  const litAlpha = 0.6 + 0.4 * beatPulse;
  const glowAlpha = 0.25 + 0.2 * beatPulse;
  const glowR = 9 + 5 * beatPulse;
  const bulbR = 4 + 1.5 * beatPulse;

  for (let i = 0; i < n; i++) {
    for (let k = 1; k <= 3; k++) {
      const t = k / 4;
      const idx = i * 3 + k;
      const x = i * seg + seg * t;
      const y = 2 + 4 * sag * t * (1 - t) + 3;
      const lit = (idx + step) % 2 === 0;
      ctx.fillStyle = GARLAND_COLORS[idx % 4];
      if (lit && !fxLow) {
        ctx.globalAlpha = glowAlpha;
        ctx.beginPath();
        ctx.arc(x, y, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = lit ? litAlpha : 0.28;
      ctx.beginPath();
      ctx.arc(x, y, lit ? bulbR : 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/* ---------------- Countdown 3-2-1 ---------------- */
function drawCountdown() {
  const n = Math.max(1, Math.ceil(countdownLeft));
  if (n !== lastCountNum) {
    lastCountNum = n;
    playTone(n === 1 ? 660 : 440, 0.14, "sine", 0.22);
    haptic("selection");
  }
  const t = Math.min(1, 1 - (countdownLeft - (n - 1)));
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "900 20px -apple-system, Roboto, sans-serif";
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillText("Приготуйся! Тапай, щоб підстрибувати", W / 2 + 1.5, H * 0.6 + 1.5);
  ctx.fillStyle = "#ffffff";
  ctx.fillText("Приготуйся! Тапай, щоб підстрибувати", W / 2, H * 0.6);
  const size = Math.round(110 * (1.25 - 0.25 * Math.min(1, t * 3)));
  ctx.globalAlpha = 1 - t * 0.5;
  ctx.font = `900 ${size}px -apple-system, Roboto, sans-serif`;
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillText(String(n), W / 2 + 3, H * 0.46 + 3);
  ctx.fillStyle = "#fde047";
  ctx.fillText(String(n), W / 2, H * 0.46);
  ctx.restore();
}

function drawFirTree(x, baseY, h, color, c = ctx) {
  const w = h * 0.58;
  c.fillStyle = color;
  c.fillRect(x - h * 0.04, baseY - h * 0.14, h * 0.08, h * 0.14);
  for (let k = 0; k < 3; k++) {
    const tw = w * (1 - k * 0.22);
    const y0 = baseY - h * 0.12 - k * h * 0.25;
    const tierH = h * 0.42;
    const y1 = y0 - tierH;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x - tw / 2, y0);
    c.lineTo(x + tw / 2, y0);
    c.lineTo(x, y1);
    c.closePath();
    c.fill();

    c.fillStyle = "rgba(226, 232, 240, 0.32)";
    c.beginPath();
    c.moveTo(x, y1);
    c.lineTo(x + tw * 0.2, y1 + tierH * 0.38);
    c.lineTo(x - tw * 0.2, y1 + tierH * 0.38);
    c.closePath();
    c.fill();
  }
}

function drawBuildingDecor(x, baseY, h, color, c = ctx) {
  const w = h * 0.5;
  const top = baseY - h;
  c.fillStyle = color;
  c.fillRect(x - w / 2, top, w, h);

  c.fillStyle = "rgba(255, 255, 255, 0.06)";
  c.fillRect(x - w / 2, top, w * 0.12, h);
  c.fillRect(x + w * 0.38, top, w * 0.12, h);

  const rows = Math.max(2, Math.floor(h / 22));
  const cols = Math.max(2, Math.floor(w / 14));
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = x - w / 2 + 6 + col * ((w - 12) / (cols - 1 || 1));
      const wy = top + 8 + r * ((h - 16) / (rows - 1 || 1));
      const seed = (r * 7 + col * 13 + Math.round(x)) % 5;
      c.fillStyle = seed !== 0 ? "#fde68a" : "rgba(255,255,255,0.1)";
      c.fillRect(wx - 2, wy - 2.5, 4, 5);
    }
  }
}

function drawFairDecor(x, baseY, h, color, c = ctx) {
  const w = Math.max(44, h * 0.72);
  const top = baseY - h;
  const bodyTop = top + h * 0.34;
  const bodyH = h * 0.66;

  c.fillStyle = color;
  c.fillRect(x - w / 2, bodyTop, w, bodyH);

  c.fillStyle = "#f59e0b";
  c.beginPath();
  c.moveTo(x - w * 0.6, bodyTop + 4);
  c.lineTo(x + w * 0.6, bodyTop + 4);
  c.lineTo(x, top);
  c.closePath();
  c.fill();

  c.fillStyle = "#fde68a";
  c.fillRect(x - w * 0.34, bodyTop + bodyH * 0.24, w * 0.68, bodyH * 0.34);

  const lamps = 5;
  for (let i = 0; i < lamps; i++) {
    const lx = x - w * 0.44 + i * ((w * 0.88) / (lamps - 1));
    c.fillStyle = i % 2 === 0 ? "#fde047" : "#fb7185";
    c.beginPath();
    c.arc(lx, bodyTop + 8, 3, 0, Math.PI * 2);
    c.fill();
  }
}

/* ---------------- Cached layers (performance) ---------------- */
let bgStatic = null, treeStrips = [], pipePattern = null;
const TREE_PERIOD = 20;
function treeLayersForMap(meta) {
  return [
    { factor: 0.18, off: 50, height: 74, spacing: 58, color: meta.decoColorFar },
    { factor: 0.42, off: 34, height: 104, spacing: 96, color: meta.decoColorNear },
  ];
}

function buildCaches() {
  const meta = currentMap();
  const TREE_LAYERS = treeLayersForMap(meta);

  const c = document.createElement("canvas");
  c.width = Math.ceil(W * dpr); c.height = Math.ceil(H * dpr);
  const g = c.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, meta.sky[0]); sky.addColorStop(0.55, meta.sky[1]); sky.addColorStop(1, meta.sky[2]);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  for (const st of stars) {
    g.fillStyle = `rgba(255, 255, 255, ${st.a})`;
    g.beginPath(); g.arc(st.x * W, st.y * H, st.r, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = meta.moon; g.beginPath(); g.arc(W * 0.82, H * 0.16, 28, 0, Math.PI * 2); g.fill();
  g.fillStyle = meta.groundBody; g.beginPath();
  g.moveTo(0, H); g.lineTo(0, H - 95);
  g.quadraticCurveTo(W * 0.3, H - 145, W * 0.65, H - 90);
  g.quadraticCurveTo(W * 0.85, H - 65, W, H - 105);
  g.lineTo(W, H); g.fill();
  bgStatic = c;

  treeStrips = TREE_LAYERS.map((L) => {
    const w = TREE_PERIOD * L.spacing, h = Math.ceil(L.height * 1.4) + 4;
    const tc = document.createElement("canvas");
    tc.width = Math.ceil(w * dpr); tc.height = Math.ceil(h * dpr);
    const tg = tc.getContext("2d");
    tg.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < TREE_PERIOD; i++) {
      const h1 = ((i * 9301 + 49297) % 233280) / 233280;
      const h2 = ((i * 7919 + 12345) % 233280) / 233280;
      const x = i * L.spacing + L.spacing / 2 + (h2 - 0.5) * L.spacing * 0.5;
      const th = L.height * (0.72 + h1 * 0.6);
      if (meta.decoType === "buildings") {
        drawBuildingDecor(x, h - 2, th, L.color, tg);
        drawBuildingDecor(x - w, h - 2, th, L.color, tg);
      } else if (meta.decoType === "fair") {
        if (i % 2 === 0) {
          drawFairDecor(x, h - 2, th * 0.88, L.color, tg);
          drawFairDecor(x - w, h - 2, th * 0.88, L.color, tg);
        } else {
          drawFirTree(x, h - 2, th, L.color, tg);
          drawFirTree(x - w, h - 2, th, L.color, tg);
        }
      } else {
        drawFirTree(x, h - 2, th, L.color, tg);
        drawFirTree(x - w, h - 2, th, L.color, tg);
      }
    }
    return { c: tc, w, h };
  });

  buildPipePattern();
}

function buildPipePattern() {
  pipePattern = null;
  const meta = currentMap();
  try {
    const w = PIPE_WIDTH, th = 28;
    const tc = document.createElement("canvas");
    tc.width = Math.ceil(w * dpr); tc.height = Math.ceil(th * dpr);
    const g = tc.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = meta.pipeBody; g.fillRect(0, 0, w, th);
    g.fillStyle = meta.pipeStripe;
    for (let sy = -w; sy < th; sy += 28) {
      g.beginPath();
      g.moveTo(0, sy); g.lineTo(w, sy + w * 0.65); g.lineTo(w, sy + w * 0.65 + 13); g.lineTo(0, sy + 13);
      g.closePath(); g.fill();
    }
    const shade = g.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, "rgba(0,0,0,0.22)");
    shade.addColorStop(0.35, "rgba(255,255,255,0.15)");
    shade.addColorStop(1, "rgba(0,0,0,0.3)");
    g.fillStyle = shade; g.fillRect(0, 0, w, th);
    const pat = ctx.createPattern(tc, "repeat");
    if (pat.setTransform) pat.setTransform(new DOMMatrix().scale(1 / dpr));
    else if (dpr !== 1) return;
    pipePattern = pat;
  } catch (_) {
    pipePattern = null;
  }
}

function trackPerf(ms) {
  if (state !== "playing" || settingsOpen || !(ms > 0) || ms > 200) return;
  perfAvg = perfAvg * 0.92 + ms * 0.08;
  perfBad = perfAvg > 27 ? perfBad + 1 : 0;
  if (perfBad > 75 && qualityLevel > 0) {
    qualityLevel--;
    perfBad = 0;
    perfAvg = 16;
    if (qualityLevel <= 1) qualityDpr = 1;
    fxLow = qualityLevel === 0;
    resize();
  }
}

function drawBackground(time) {
  const meta = currentMap();
  const TREE_LAYERS = treeLayersForMap(meta);
  if (meta.bgImageKey) {
    const rec = mapBgImages[meta.bgImageKey];
    if (rec && rec.loaded) {
      drawImageCover(ctx, rec.img, 0, 0, W, H);
      ctx.fillStyle = meta.groundTop;
      ctx.fillRect(0, H - 36, W, 36);
      if (stormLevel > 0.01) {
        ctx.fillStyle = `rgba(186, 200, 220, ${0.14 * stormLevel})`;
        ctx.fillRect(0, 0, W, H);
      }
      return;
    }
  }
  if (bgStatic) ctx.drawImage(bgStatic, 0, 0, W, H);

  for (let i = 0; i < TREE_LAYERS.length; i++) {
    const L = TREE_LAYERS[i], st = treeStrips[i];
    if (!st) continue;
    const y = H - L.off - st.h + 2;
    for (let x = -((bgScroll * L.factor) % st.w); x < W; x += st.w) ctx.drawImage(st.c, x, y, st.w, st.h);
  }

  ctx.fillStyle = meta.groundTop;
  ctx.fillRect(0, H - 36, W, 36);

  if (stormLevel > 0.01) {
    ctx.fillStyle = `rgba(186, 200, 220, ${0.14 * stormLevel})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawCandyPipe(x, y, w, h, isTop) {
  if (h <= 0) return;
  const meta = currentMap();
  if (pipePattern && w === PIPE_WIDTH) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = pipePattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    ctx.fillStyle = meta.pipeCap;
    ctx.beginPath();
    ctx.roundRect(x - 5, isTop ? y + h - 16 : y, w + 10, 16, 6);
    ctx.fill();
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = meta.pipeBody;
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = meta.pipeStripe;
  const step = 28;
  for (let sy = y - w; sy < y + h + w; sy += step) {
    ctx.beginPath();
    ctx.moveTo(x, sy);
    ctx.lineTo(x + w, sy + w * 0.65);
    ctx.lineTo(x + w, sy + w * 0.65 + 13);
    ctx.lineTo(x, sy + 13);
    ctx.closePath();
    ctx.fill();
  }

  const shade = ctx.createLinearGradient(x, 0, x + w, 0);
  shade.addColorStop(0, "rgba(0,0,0,0.22)");
  shade.addColorStop(0.35, "rgba(255,255,255,0.15)");
  shade.addColorStop(1, "rgba(0,0,0,0.3)");
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  const capY = isTop ? y + h - 16 : y;
  ctx.fillStyle = meta.pipeCap;
  ctx.beginPath();
  ctx.roundRect(x - 5, capY, w + 10, 16, 6);
  ctx.fill();
}

function drawCoin(c, dt) {
  c.pulse += dt * 5;
  const scaleX = 0.75 + Math.abs(Math.cos(c.pulse)) * 0.25;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(scaleX, 1);

  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(0, 0, c.r, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#ca8a04";
  ctx.stroke();

  ctx.fillStyle = "#fef08a";
  ctx.beginPath();
  ctx.arc(-3, -3, c.r * 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBonusStar(b, dt) {
  b.pulse += dt * 4;
  const glow = 0.55 + Math.abs(Math.sin(b.pulse)) * 0.45;
  ctx.save();
  ctx.translate(b.x, b.y);

  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, b.r * 2.2);
  grad.addColorStop(0, `rgba(99, 241, 238, ${0.55 * glow})`);
  grad.addColorStop(1, "rgba(99, 241, 238, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, b.r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(b.pulse * 0.3);
  ctx.fillStyle = "#a5f3fc";
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const angle = (Math.PI / 2) * i;
    const outerX = Math.cos(angle) * b.r;
    const outerY = Math.sin(angle) * b.r;
    const innerAngle = angle + Math.PI / 4;
    const innerX = Math.cos(innerAngle) * b.r * 0.42;
    const innerY = Math.sin(innerAngle) * b.r * 0.42;
    if (i === 0) ctx.moveTo(outerX, outerY);
    else ctx.lineTo(outerX, outerY);
    ctx.lineTo(innerX, innerY);
  }
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = "#6366f1";
  ctx.stroke();
  ctx.restore();
}

function drawShieldOrb(s, dt) {
  s.pulse += dt * 4;
  const glow = 0.55 + Math.abs(Math.sin(s.pulse)) * 0.45;
  ctx.save();
  ctx.translate(s.x, s.y);

  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, s.r * 2.2);
  grad.addColorStop(0, `rgba(56, 189, 248, ${0.55 * glow})`);
  grad.addColorStop(1, "rgba(56, 189, 248, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, s.r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#bae6fd";
  ctx.beginPath();
  ctx.moveTo(0, -s.r);
  ctx.quadraticCurveTo(s.r, -s.r * 0.6, s.r * 0.75, 0);
  ctx.quadraticCurveTo(s.r * 0.5, s.r * 0.8, 0, s.r * 1.1);
  ctx.quadraticCurveTo(-s.r * 0.5, s.r * 0.8, -s.r * 0.75, 0);
  ctx.quadraticCurveTo(-s.r, -s.r * 0.6, 0, -s.r);
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0ea5e9";
  ctx.stroke();
  ctx.restore();
}

let cachedFogGrad = null;
let cachedFogKey = "";
function drawFog(forScore) {
  const radius = currentFogRadius(forScore);
  if (radius >= W) return;

  const startX = bird.x;
  const meta = currentMap();
  const key = `${Math.round(startX)}_${Math.round(radius)}_${H}_${meta.fogColor}`;
  if (key !== cachedFogKey) {
    cachedFogKey = key;
    const grad = ctx.createLinearGradient(startX, 0, startX + radius, 0);
    grad.addColorStop(0, `rgba(${meta.fogColor}, 0)`);
    grad.addColorStop(0.5, `rgba(${meta.fogColor}, 0)`);
    grad.addColorStop(1, `rgba(${meta.fogColor}, 0.96)`);
    cachedFogGrad = grad;
  }
  ctx.fillStyle = cachedFogGrad;
  ctx.fillRect(startX, 0, Math.max(0, W - startX), H);
}

function drawFallbackCharacter(color) {
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 6, 16, 0, Math.PI * 2);
  ctx.arc(0, -10, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-10, -17);
  ctx.lineTo(10, -17);
  ctx.lineTo(0, -32);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#f97316";
  ctx.beginPath();
  ctx.moveTo(8, -10);
  ctx.lineTo(18, -8);
  ctx.lineTo(8, -6);
  ctx.closePath();
  ctx.fill();
}

function skinSprite(rec) {
  if (rec.sprite && rec.spriteDpr === dpr) return rec.sprite;
  const img = rec.img, box = Math.round(84 * dpr);
  const k = Math.min(box / img.naturalWidth, box / img.naturalHeight, 1);
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, w, h);
  rec.sprite = c; rec.spriteDpr = dpr;
  return c;
}

let shieldAuraPulse = 0;
function drawPlayer(dt) {
  if (shieldActive) {
    shieldAuraPulse += (dt || 0.016) * 6;
    const pulse = 0.6 + Math.abs(Math.sin(shieldAuraPulse)) * 0.4;
    ctx.save();
    ctx.translate(bird.x, bird.y);
    const ringGrad = ctx.createRadialGradient(0, 0, bird.radius * 0.8, 0, 0, bird.radius * 1.9);
    ringGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
    ringGrad.addColorStop(0.75, `rgba(56, 189, 248, ${0.35 * pulse})`);
    ringGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(0, 0, bird.radius * 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = `rgba(125, 211, 252, ${0.8 * pulse})`;
    ctx.beginPath();
    ctx.arc(0, 0, bird.radius * 1.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(bird.x, bird.y);
  const tilt = Math.max(-0.45, Math.min(0.6, bird.vy / 650));
  ctx.rotate(tilt);

  const skinKey = ALL_SKIN_META[playerState.selectedSkin] ? playerState.selectedSkin : "snowman";
  const meta = ALL_SKIN_META[skinKey];
  const rec = skinImages[skinKey];

  if (rec && rec.loaded && rec.img.naturalWidth > 0) {
    const size = bird.radius * 2.5;
    const aspect = rec.img.naturalWidth / rec.img.naturalHeight;
    let drawW = size, drawH = size;
    if (aspect > 1) drawH = size / aspect;
    else drawW = size * aspect;
    ctx.drawImage(skinSprite(rec), -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    drawFallbackCharacter(meta.fallback);
  }
  ctx.restore();
}

function drawFrozenWorld() {
  for (const p of pipes) {
    const gy = p.drawGapY ?? p.gapY;
    const gap = p.gap || PIPE_GAP_BASE;
    const bottomY = gy + gap / 2;
    drawCandyPipe(p.x, 0, PIPE_WIDTH, gy - gap / 2, true);
    drawCandyPipe(p.x, bottomY, PIPE_WIDTH, H - 36 - bottomY, false);
  }
  for (const c of coins) if (!c.collected) drawCoin(c, 0);
  for (const b of bonusStars) if (!b.collected) drawBonusStar(b, 0);
  for (const sh of shields) if (!sh.collected) drawShieldOrb(sh, 0);
  if (boss) {
    if (boss.kind === "golem") {
      for (const s of boss.snowballs) { ctx.save(); ctx.fillStyle = "#f8fafc"; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      drawSnowGolem(boss.x, boss.y, boss.t);
    } else if (boss.kind === "deer") {
      if (boss.phase === "narrow") {
        const topH = boss.centerY - boss.gapNow / 2;
        const bottomY = boss.centerY + boss.gapNow / 2;
        drawIceWall(boss.wallX, topH, bottomY, H - 36 - bottomY);
      }
      drawDeerShaman(boss.x, boss.y, boss.t);
    } else {
      for (const g of boss.gifts) drawGift(g);
      drawSanta(boss.x, boss.y);
    }
  }
  drawFog(fogScore());
}

function spawnTrail(dt, worldSpeed) {
  trailAcc += dt * 38;
  let rgb = "255, 255, 255";
  if (shieldActive) rgb = "125, 211, 252";
  else if (coinMultiplier > 1) rgb = "253, 224, 71";
  while (trailAcc >= 1) {
    trailAcc -= 1;
    const life = 0.45 + Math.random() * 0.4;
    particles.push({
      x: bird.x - 14 + (Math.random() - 0.5) * 6,
      y: bird.y + (Math.random() - 0.3) * 18,
      vx: -(worldSpeed * 0.55) - Math.random() * 40,
      vy: (Math.random() - 0.5) * 50,
      gravity: 40,
      life,
      maxLife: life,
      r: 1.5 + Math.random() * 2.2,
      rgb,
    });
  }
}

function spawnDeathBurst() {
  const bx = Math.max(10, Math.min(W - 10, bird.x));
  const by = Math.max(10, Math.min(H - 40, bird.y));
  for (let i = 0; i < 46; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 70 + Math.random() * 220;
    const life = 0.9 + Math.random() * 0.7;
    particles.push({
      x: bx + (Math.random() - 0.5) * 14,
      y: by + (Math.random() - 0.5) * 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 90,
      gravity: 520,
      life,
      maxLife: life,
      r: 2 + Math.random() * 3.4,
      rgb: Math.random() < 0.65 ? "255, 255, 255" : "186, 230, 253",
    });
  }
}

function updateAndDrawParticles(dt) {
  if (particles.length > 150) particles.splice(0, particles.length - 150);
  let lastRgb = "";
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const a = p.life / p.maxLife;
    if (p.rgb !== lastRgb) { ctx.fillStyle = `rgb(${p.rgb})`; lastRgb = p.rgb; }
    ctx.globalAlpha = a * 0.9;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (0.5 + 0.5 * a), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawStorm(dt) {
  if (stormLevel < 0.02 || fxLow) return;
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.5 * stormLevel})`;
  ctx.beginPath();
  for (const f of stormFlakes) {
    f.x += f.speedX * dt;
    f.y += f.speedY * dt;
    if (f.y > H || f.x < -30) {
      f.x = Math.random() * (W + 120);
      f.y = -10 - Math.random() * 40;
    }
    ctx.moveTo(f.x, f.y);
    ctx.lineTo(f.x - f.speedX * 0.035, f.y - f.speedY * 0.035);
  }
  ctx.stroke();
  ctx.restore();
}

function scheduleGameFrame() {
  if (document.hidden || frameRequestId !== null) return;

  frameRequestId = requestAnimationFrame((timestamp) => {
    frameRequestId = null;
    updateAndRender(timestamp);
  });
}

function updateAndRender(timestamp) {
  const frameMs = timestamp - lastTime;
  const rawDt = Math.min(0.05, frameMs / 1000 || 0.016);
  trackPerf(frameMs);
  let dt = settingsOpen ? 0 : rawDt;
  const realDt = dt;
  lastTime = timestamp;

  const weatherK = Math.min(1, dt * 1.2);
  stormLevel += ((score >= STORM_SCORE ? 1 : 0) - stormLevel) * weatherK;
  const scrollSpeed = state === "playing" && activeTab === "play"
    ? currentPipeSpeed(score)
    : (state === "start" || state === "countdown" ? 35 : 0);
  bgScroll += scrollSpeed * dt;

  drawBackground(timestamp);
  beatPulse = Math.max(0, beatPulse - dt * 2.2);
  drawGarland(timestamp);

  ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
  ctx.beginPath();
  const snowN = fxLow ? 30 : snowflakes.length;
  for (let si = 0; si < snowN; si++) {
    const f = snowflakes[si];
    f.y += f.speedY * dt;
    f.x += f.speedX * dt;
    if (f.y > H) { f.y = -5; f.x = Math.random() * W; }
    if (f.x < 0) f.x = W;
    if (f.x > W) f.x = 0;
    ctx.moveTo(f.x + f.r, f.y);
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
  }
  ctx.fill();

  if (!(state === "playing" && activeTab === "play") && activeEvent) {
    endEvent();
  }

  if (state === "playing" && activeTab === "play") {
    updateEvents(realDt);
    dt *= timeScale;
    if (activeEvent?.wind) {
      windTimer -= dt;
      if (windTimer <= 0) {
        windTimer = 0.7 + Math.random() * 0.6;
        bird.vy += (Math.random() < 0.5 ? -1 : 1) * 170;
        spawnCoinFeedback(bird.x + 34, bird.y, "💨");
      }
    }
    if (activeEvent?.coinRain && !boss) {
      rainTimer -= dt;
      if (rainTimer <= 0) {
        rainTimer = 0.45;
        coins.push({
          x: W + 40,
          y: Math.max(110, Math.min(H - 110, lastGapY + (Math.random() * 2 - 1) * 45)),
          r: 15, collected: false, pulse: Math.random() * Math.PI * 2,
        });
      }
    }
    bird.vy += GRAVITY * (activeEvent?.gravityScale || 1) * dt;
    bird.y += bird.vy * dt;

    const speedNow = currentPipeSpeed(score);
    questProgress("meters", speedNow * dt / 50);

    if (!boss) spawnTimer += dt;
    if (!boss && spawnTimer >= SPAWN_INTERVAL) {
      spawnTimer = 0;
      spawnPipeAndCoin();
    }

    for (let i = pipes.length - 1; i >= 0; i--) {
      const p = pipes[i];
      p.x -= speedNow * dt;
      p.age = (p.age || 0) + dt;

      let effectiveGapY = p.gapY;
      if (p.osc) {
        effectiveGapY = p.osc.baseY + Math.sin(p.age * p.osc.speed + p.osc.phase) * p.osc.amp;
        effectiveGapY = Math.max(p.osc.minCenter, Math.min(p.osc.maxCenter, effectiveGapY));
      }

      const gap = p.gap || PIPE_GAP_BASE;
      const topH = effectiveGapY - gap / 2;
      const bottomY = effectiveGapY + gap / 2;
      const bottomH = H - 36 - bottomY;
      p.drawGapY = effectiveGapY;

      drawCandyPipe(p.x, 0, PIPE_WIDTH, topH, true);
      drawCandyPipe(p.x, bottomY, PIPE_WIDTH, bottomH, false);

      if (!p.passed && p.x + PIPE_WIDTH < bird.x) {
        p.passed = true;
        addScore(1);
      }

      const hitR = bird.radius * 0.78;
      const inX = bird.x + hitR > p.x && bird.x - hitR < p.x + PIPE_WIDTH;

      if (inX) {
        const clearance = Math.min(bird.y - topH, bottomY - bird.y) - hitR;
        p.minClear = Math.min(p.minClear ?? Infinity, clearance);
      }
      if (!p.nearDone && p.x + PIPE_WIDTH < bird.x - hitR) {
        p.nearDone = true;
        if (p.minClear !== undefined && p.minClear >= 0 && p.minClear < NEAR_MISS_CLEARANCE) {
          const bonus = coinMul();
          runCoins += bonus;
          questProgress("near", 1);
          achProgress("near_25", 1);
          spawnCoinFeedback(bird.x + 36, bird.y - 34, `Майже! +${bonus}`);
          sfxCoin();
          haptic("impact", "medium");
          updateUI();
        }
      }

      if (inX && (bird.y - hitR < topH || bird.y + hitR > bottomY) && !shieldActive) {
        triggerGameOver();
      }

      if (p.x + PIPE_WIDTH < -40) pipes.splice(i, 1);
    }

    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      c.x -= speedNow * dt;
      if (activeEvent?.magnet && !c.collected) {
        const mx = bird.x - c.x, my = bird.y - c.y, md = Math.hypot(mx, my);
        if (md < 190 && md > 1) { c.x += (mx / md) * 520 * dt; c.y += (my / md) * 520 * dt; }
      }

      if (!c.collected) {
        drawCoin(c, dt);
        const dx = bird.x - c.x;
        const dy = bird.y - c.y;
        if (Math.hypot(dx, dy) < bird.radius + c.r) {
          c.collected = true;
          runCoins += coinMul();
          questProgress("coins", 1);
          spawnCoinFeedback(c.x, c.y, coinMul());
          sfxCoin();
          haptic("selection");
          updateUI();
        }
      }

      if (c.x < -40 || c.collected) coins.splice(i, 1);
    }

    for (let i = bonusStars.length - 1; i >= 0; i--) {
      const b = bonusStars[i];
      b.x -= speedNow * dt;

      if (!b.collected) {
        drawBonusStar(b, dt);
        const dx = bird.x - b.x;
        const dy = bird.y - b.y;
        if (Math.hypot(dx, dy) < bird.radius + b.r) {
          b.collected = true;
          coinMultiplier = 2;
          multiplierTimeLeft = BONUS_MULTIPLIER_DURATION;
          spawnCoinFeedback(b.x, b.y, "x2!");
          sfxCaseWin();
          haptic("notification", "success");
        }
      }

      if (b.x < -40 || b.collected) bonusStars.splice(i, 1);
    }

    for (let i = shields.length - 1; i >= 0; i--) {
      const s = shields[i];
      s.x -= speedNow * dt;

      if (!s.collected) {
        drawShieldOrb(s, dt);
        if (Math.hypot(bird.x - s.x, bird.y - s.y) < bird.radius + s.r) {
          s.collected = true;
          shieldActive = true;
          shieldTimeLeft = SHIELD_DURATION;
          spawnCoinFeedback(s.x, s.y, "🛡️");
          sfxCaseWin();
          haptic("notification", "success");
        }
      }

      if (s.x < -40 || s.collected) shields.splice(i, 1);
    }

    if (shieldActive) {
      shieldTimeLeft = Math.max(0, shieldTimeLeft - dt);
      elShieldPill.classList.add("active");
      setTxt(elShieldPill, `🛡️ Щит: ${Math.ceil(shieldTimeLeft)}с`);
      if (shieldTimeLeft <= 0) {
        shieldActive = false;
        elShieldPill.classList.remove("active");
      }
    }

    if (multiplierTimeLeft > 0) {
      multiplierTimeLeft = Math.max(0, multiplierTimeLeft - dt);
      elMultiplierPill.classList.add("active");
      setTxt(elMultiplierPill, `⚡ x2 монети: ${Math.ceil(multiplierTimeLeft)}с`);
      if (multiplierTimeLeft <= 0) {
        coinMultiplier = 1;
        elMultiplierPill.classList.remove("active");
      }
    }

    if (activeEvent?.blizzard) {
      windTimer -= dt;
      if (windTimer <= 0) {
        windTimer = 0.55 + Math.random() * 0.45;
        bird.vy += (Math.random() < 0.5 ? -1 : 1) * 215;
        spawnCoinFeedback(bird.x + 34, bird.y, "🌪️");
      }
    }
    if (activeEvent?.santaRain && !boss) {
      updateSantaRain(dt);
    }
    for (let i = giftBoxes.length - 1; i >= 0; i--) {
      const gb = giftBoxes[i];
      if (gb.santaDrop) {
        gb.y += (gb.vy || 105) * dt;
        gb.x -= speedNow * 0.25 * dt;
      } else {
        gb.x -= speedNow * dt;
      }
      if (!gb.collected) {
        gb.pulse += dt * 4;
        ctx.save();
        ctx.translate(gb.x, gb.y);
        ctx.rotate(Math.sin(gb.pulse) * 0.12);
        ctx.fillStyle = gb.santaDrop ? "#ef4444" : "#ec4899";
        ctx.beginPath();
        ctx.roundRect(-gb.r, -gb.r, gb.r * 2, gb.r * 2, 6);
        ctx.fill();
        ctx.fillStyle = "#fde047";
        ctx.fillRect(-3, -gb.r, 6, gb.r * 2);
        ctx.fillRect(-gb.r, -3, gb.r * 2, 6);
        ctx.restore();
        if (Math.hypot(bird.x - gb.x, bird.y - gb.y) < bird.radius + gb.r) {
          gb.collected = true;
          if (gb.santaDrop) {
            const roll = Math.random();
            if (roll < 0.45) {
              const bonusCoins = 5 * coinMul();
              runCoins += bonusCoins;
              spawnCoinFeedback(gb.x, gb.y, `🎁 +${bonusCoins} 🪙`);
            } else if (roll < 0.75) {
              shieldActive = true;
              shieldTimeLeft = Math.max(shieldTimeLeft, 6);
              spawnCoinFeedback(gb.x, gb.y, "🎁 🛡️ Щит!");
            } else {
              coinMultiplier = 2;
              multiplierTimeLeft = Math.max(multiplierTimeLeft, 7);
              spawnCoinFeedback(gb.x, gb.y, "🎁 ⚡ x2!");
            }
          } else {
            const bonusCoins = 3 * coinMul();
            runCoins += bonusCoins;
            coinMultiplier = 2;
            multiplierTimeLeft = Math.max(multiplierTimeLeft, 5);
            spawnCoinFeedback(gb.x, gb.y, `🎁 +${bonusCoins} & x2`);
          }
          sfxCoin();
          haptic("notification", "success");
          updateUI();
        }
      }
      if (gb.x < -40 || gb.y > H - 20 || gb.collected) giftBoxes.splice(i, 1);
    }
    if (activeEvent?.snowWind) updateWindFlakes(dt);
    if (activeEvent?.fireworks) updateFireworks(dt);
    if (state === "playing") updateBoss(dt, speedNow);
    spawnTrail(dt, speedNow);
    drawFog(fogScore());
    updateAndDrawFeedback(dt);

    if (state === "playing" && (bird.y + bird.radius >= H - 36 || bird.y - bird.radius <= 0)) {
      triggerGameOver();
    }
  } else if (state === "start" || state === "countdown") {
    bird.x = Math.min(120, W * 0.26);
    bird.y = H * 0.45 + Math.sin(timestamp * 0.004) * 8;
    if (state === "countdown" && activeTab === "play") {
      countdownLeft -= dt;
      drawCountdown();
      if (countdownLeft <= 0) {
        state = "playing";
        runStartPerfMs = performance.now();
        bird.vy = JUMP_VEL * 0.75;
        spawnTimer = 0.5;
        sfxJump();
        haptic("impact", "medium");
      }
    }
  } else {
    if (state === "gameover") drawFrozenWorld();
    updateAndDrawFeedback(dt);
  }

  updateAndDrawParticles(dt);
  if (!birdDead) drawPlayer(dt);
  drawStorm(dt);
  if (activeEvent?.mono) {
    ctx.save();
    ctx.globalCompositeOperation = "saturation";
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  if (activeEvent?.invert) {
    ctx.save();
    ctx.globalCompositeOperation = "difference";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  scheduleGameFrame();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (frameRequestId !== null) {
      cancelAnimationFrame(frameRequestId);
      frameRequestId = null;
    }
    return;
  }

  lastTime = performance.now();
  scheduleGameFrame();
});

canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  flap();
});

canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });

window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp") {
    e.preventDefault();
    flap();
  }
});

startBtn.addEventListener("click", () => { startMusic(); resetGame(); });
restartBtn.addEventListener("click", () => { startMusic(); resetGame(); });
canvas.addEventListener("pointerdown", startMusic, { once: true });

cachesReady = true;
buildCaches();
lastTime = performance.now();
scheduleGameFrame();
syncAndFlush();
refreshLeaderboards();
renderMaps();

/* ---------------- Щоденна серія входів (Streak) ---------------- */
const STREAK_KEY = `cf_streak_${userIdKey}`;
const STREAK_REWARDS = [5, 10, 15, 20, 25, 30, 50];
function loadStreak() {
  const today = questDay();
  let st = { count: 0, lastDay: -1, claimedDay: -1 };
  try {
    const raw = JSON.parse(localStorage.getItem(STREAK_KEY) || "null");
    if (raw && typeof raw.count === "number") st = raw;
  } catch (_) {}
  if (st.lastDay === -1) {
    st.count = 1;
    st.lastDay = today;
  } else if (today === st.lastDay) {
    // same day
  } else if (today === st.lastDay + 1) {
    st.count += 1;
    st.lastDay = today;
  } else if (today > st.lastDay + 1) {
    st.count = 1;
    st.lastDay = today;
  }
  try { localStorage.setItem(STREAK_KEY, JSON.stringify(st)); } catch (_) {}
  return st;
}
let streakState = loadStreak();
if (streakState.lastDay === questDay() && streakState.count >= 1) {
  // перший вхід сьогодні вже зафіксовано в loadStreak(); нараховуємо XP один раз на день
  const dailyXpKey = `cf_daily_xp_${userIdKey}`;
  const today = questDay();
  const lastXpDay = Number(localStorage.getItem(dailyXpKey) || -1);
  if (lastXpDay !== today) {
    localStorage.setItem(dailyXpKey, String(today));
    addXp("daily_login");
  }
}
function streakRewardAmount(dayNum) {
  return STREAK_REWARDS[Math.min(Math.max(0, dayNum - 1), STREAK_REWARDS.length - 1)];
}
function canClaimStreak() {
  return streakState.claimedDay !== questDay();
}

/* ---------------- Досягнення (Ачівки) ---------------- */
const ACH_LIST = [
  { id: "boss_1",    icon: "🎅", title: "Перший Санта", desc: "Перемогти боса Санту", target: 1, reward: 25 },
  { id: "near_25",   icon: "😮", title: "Майстер «Майже!»", desc: "Зробити 25 прольотів «Майже!»", target: 25, reward: 30 },
  { id: "score_100", icon: "💯", title: "Сотня", desc: "Набрати 100 очок за один забіг", target: 100, reward: 40 },
  { id: "skins_all", icon: "🎭", title: "Колекціонер", desc: "Відкрити всі скіни в грі", target: ALL_SKIN_ORDER.length, reward: 35 },
];
const ACH_KEY = `cf_ach_${userIdKey}`;
let achState = (() => {
  try { return JSON.parse(localStorage.getItem(ACH_KEY) || "{}") || {}; } catch (_) { return {}; }
})();
function saveAch() { try { localStorage.setItem(ACH_KEY, JSON.stringify(achState)); } catch (_) {} }
function achEntry(id) {
  if (!achState[id]) achState[id] = { progress: 0, claimed: false };
  return achState[id];
}
function achProgress(id, val, isMax) {
  const def = ACH_LIST.find((a) => a.id === id);
  if (!def) return;
  const entry = achEntry(id);
  const before = entry.progress || 0;
  const after = isMax ? Math.max(before, val) : before + val;
  entry.progress = after;
  saveAch();
  if (before < def.target && after >= def.target && !entry.claimed) {
    spawnCoinFeedback(W / 2, H * 0.38, `🏅 ${def.title}!`);
    sfxCaseWin();
    haptic("notification", "success");
    updateQuestDot();
  }
}
function syncSkinAch() {
  achProgress("skins_all", playerState.unlockedSkins.length, true);
}
syncSkinAch();

function achClaimable() {
  return ACH_LIST.some((a) => {
    const e = achEntry(a.id);
    return !e.claimed && (e.progress || 0) >= a.target;
  });
}

const origQuestClaimable = questClaimable;
questClaimable = function () {
  return origQuestClaimable() || canClaimStreak() || achClaimable();
};

const elStreakBox = document.getElementById("streak-box");
const elAchList = document.getElementById("achievements-list");

function renderStreakAndAchievements() {
  syncSkinAch();
  const today = questDay();
  const reward = streakRewardAmount(streakState.count);
  const claimable = streakState.claimedDay !== today;
  if (elStreakBox) {
    elStreakBox.innerHTML = `<div class="streak-card">
      <div class="streak-info">
        <div class="streak-title">🔥 Серія входів: ${streakState.count} дн.</div>
        <div class="streak-sub">Щоденний бонус за активність</div>
      </div>
      ${claimable
        ? `<button class="quest-claim" id="claim-streak-btn" type="button">Забрати +${reward} 🪙</button>`
        : `<span class="quest-done">✅ Сьогодні забрано</span>`}
    </div>`;
    const btn = document.getElementById("claim-streak-btn");
    if (btn) {
      btn.addEventListener("click", () => {
        if (streakState.claimedDay === questDay()) return;
        const amt = streakRewardAmount(streakState.count);
        streakState.claimedDay = questDay();
        try { localStorage.setItem(STREAK_KEY, JSON.stringify(streakState)); } catch (_) {}
        playerState.coins += amt;
        playerState.pendingCoins += amt;
        persistLocal();
        updateUI();
        renderStreakAndAchievements();
        updateQuestDot();
        sfxCoin();
        haptic("notification", "success");
        syncAndFlush();
      });
    }
  }

  if (elAchList) {
    elAchList.innerHTML = ACH_LIST.map((a) => {
      const e = achEntry(a.id);
      const p = Math.min(a.target, Math.floor(e.progress || 0));
      const done = !!e.claimed;
      const ready = !done && p >= a.target;
      return `<div class="quest-row">
        <div class="quest-top"><span class="quest-ico">${a.icon}</span><span>${a.title} — ${a.desc}</span></div>
        <div class="quest-bar"><i style="width:${(p / a.target) * 100}%"></i></div>
        <div class="quest-bottom"><span>${p}/${a.target}</span>${
          done
            ? `<span class="quest-done">✅ Отримано</span>`
            : ready
              ? `<button class="quest-claim" data-ach="${a.id}" type="button">Забрати +${a.reward} 🪙</button>`
              : `<span>Нагорода: +${a.reward} 🪙</span>`
        }</div>
      </div>`;
    }).join("");

    elAchList.querySelectorAll("[data-ach]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.ach;
        const def = ACH_LIST.find((x) => x.id === id);
        const e = achEntry(id);
        if (!def || e.claimed || (e.progress || 0) < def.target) return;
        e.claimed = true;
        saveAch();
        playerState.coins += def.reward;
        playerState.pendingCoins += def.reward;
        addXp("achievement");
        persistLocal();
        updateUI();
        renderStreakAndAchievements();
        updateQuestDot();
        sfxCoin();
        haptic("notification", "success");
        syncAndFlush();
      });
    });
  }
}

const origRenderQuests = renderQuests;
renderQuests = function () {
  origRenderQuests();
  renderStreakAndAchievements();
  renderLevelBox();
};
updateQuestDot();

/* ---------------- Новини оновлення вгорі ---------------- */
const NEWS_SEEN_KEY = "cf_news_seen_v2";
const newsScreen = document.getElementById("news-screen");
const newsBtn = document.getElementById("news-btn");
const newsClose = document.getElementById("news-close");
const newsDot = document.getElementById("news-dot");

function refreshNewsDot() {
  let seen = false;
  try { seen = localStorage.getItem(NEWS_SEEN_KEY) === "1"; } catch (_) {}
  if (newsDot) newsDot.classList.toggle("on", !seen);
}
refreshNewsDot();

if (newsBtn && newsScreen) {
  newsBtn.addEventListener("click", () => {
    newsScreen.classList.remove("hidden");
    try { localStorage.setItem(NEWS_SEEN_KEY, "1"); } catch (_) {}
    refreshNewsDot();
    haptic("selection");
  });
}
if (newsClose && newsScreen) {
  newsClose.addEventListener("click", () => {
    newsScreen.classList.add("hidden");
  });
}
