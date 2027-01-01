// Island Royale: authoritative game server. Run: npm install && npm start
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

/* ================= SHARED (also served to the browser as /shared.js) ================= */
function SHARED() {
  const SIZE = 1600, HALF = 800, STEP = 5, N = SIZE / STEP + 1, CELL = 8;
  function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  /* ---- weapons ---- */
  const W = (dmg, rate, mag, reload, spread, recoil, extra) => Object.assign({ dmg, rate, mag, reload, spread, recoil, pellets: 1, range: 400, auto: true, zoom: 1.35 }, extra);
  const WEAPONS = {
    pistol: W(12, 3.5, 12, 1.4, .014, 1, { auto: false, model: 'pistol' }),
    smg: W(14, 11, 30, 1.8, .03, .6, { model: 'smg' }),
    shotgun: W(9, 1.2, 6, 2.6, .075, 2.6, { pellets: 9, range: 60, auto: false, model: 'shotgun' }),
    ar: W(22, 7.5, 30, 2.1, .016, .9, { model: 'ar', zoom: 1.8 }),
    sniper: W(90, .75, 5, 3, .001, 3.5, { auto: false, model: 'sniper', zoom: 6, range: 900 }),
    lmg: W(18, 9, 80, 4, .028, .8, { model: 'lmg' }),
    rocket: W(100, .7, 1, 2.8, .004, 3, { proj: 'rocket', speed: 70, splash: 7, auto: false, model: 'rocket' }),
    crossbow: W(55, 1, 1, 1.6, .003, 1, { proj: 'bolt', speed: 110, grav: 7, auto: false, model: 'crossbow', zoom: 2.2 }),
    freeze: W(15, 4, 20, 2.4, .012, .5, { effect: 'freeze', model: 'freeze', rare: 1 }),
    magnet: W(8, 2.5, 15, 2.2, .02, .4, { effect: 'magnet', model: 'magnet', range: 70, rare: 1 }),
    chicken: W(60, .9, 4, 3, .006, 2, { proj: 'chicken', speed: 34, grav: 8, splash: 6, auto: false, model: 'chicken', rare: 1 }),
    portal: W(0, 1.5, 10, 2, 0, .3, { effect: 'portal', auto: false, model: 'portal', rare: 1 }),
    lightning: W(30, 3, 24, 2.5, .006, .6, { effect: 'lightning', range: 120, model: 'lightning', rare: 1 }),
    banana: W(70, .8, 3, 2.5, .01, .5, { proj: 'banana', speed: 26, grav: 18, splash: 6.5, fuse: 2, auto: false, model: 'banana', rare: 1 }),
    minigun: W(11, 18, 150, 4.5, .034, .35, { model: 'minigun', rare: 1 }),
    laser: W(20, 9, 50, 2.2, .002, .2, { effect: 'laser', model: 'laser', zoom: 2, rare: 1 }),
  };
  const ELEMENTS = ['ice', 'fire', 'lightning', 'laser'];
  /* rarity: 0 common, 1 uncommon, 2 rare, 3 epic, 4 legendary. The listed damage is the value at a weapon's lowest rarity. */
  const RARITY = ['#aab4c0', '#46d13c', '#2f9bff', '#b351ff', '#ffb31a'];
  const RAR_MUL = [1, 1.1, 1.2, 1.3, 1.42];
  const BASE_R = { pistol: 0, smg: 0, shotgun: 0, ar: 0, sniper: 2, lmg: 1, crossbow: 1, rocket: 3, freeze: 3, magnet: 3, chicken: 3, portal: 3, lightning: 3, banana: 3, minigun: 3, laser: 3 };
  for (const k in WEAPONS) WEAPONS[k].base = BASE_R[k];
  const GROW_R = [0, 1, 2, 3, 4, 4];
  const rarMul = (key, r) => WEAPONS[key] ? RAR_MUL[r] / RAR_MUL[WEAPONS[key].base] : 1;
  const dmgOf = (key, r) => Math.round(WEAPONS[key].dmg * rarMul(key, r) * 10) / 10;
  const GROW = [
    W(12, 2.4, 10, 1.5, .02, 1, { auto: false, model: 'g0' }),
    W(14, 12, 35, 1.7, .026, .5, { model: 'g1' }),
    W(23, 8, 32, 1.9, .012, .7, { model: 'g2', zoom: 2.5 }),
    W(27, 9, 90, 3.4, .022, .7, { model: 'g3' }),
    W(19, 17, 160, 3.8, .026, .3, { model: 'g4' }),
    W(135, 1.8, 14, 3, .002, 2.5, { model: 'g5', proj: 'cannon', speed: 85, splash: 8 }),
  ];

  /* ---- characters: price, names en/he/es/fr, shirt, pants, vest, head, vestType, camo, skin, hair, extras, finish ---- */
  const C = (price, en, he, es, fr, shirt, pants, vest, head, vt, camo, skin, hair, ex, finish) =>
    ({ price, n: { en, he, es, fr }, shirt, pants, vest, head, vt, camo, skin, hair, ex: ex || '', finish: finish || '' });
  const CHARS = [
    C(0, 'Recruit', 'טירון', 'Recluta', 'Recrue', 0xe6e4dc, 0x3c4a5c, 0x4b5138, 'helmet3', 'tac', 0, 1, 0x2b1d12, ''),
    C(5000, 'Desert Soldier', 'לוחם מדבר', 'Soldado del desierto', 'Soldat du désert', 0xc2a87a, 0xb59a6c, 0x8d744c, 'helmet', 'tac', 2, 2, 0x20150d, 'g'),
    C(5200, 'Jungle Soldier', "לוחם ג'ונגל", 'Soldado de la selva', 'Soldat de la jungle', 0x45592f, 0x3d4f2b, 0x2e3a22, 'boonie', 'tac', 5, 3, 0x15100c, ''),
    C(5400, 'Snow Trooper', 'לוחם שלג', 'Soldado de nieve', 'Soldat des neiges', 0xdfe5ea, 0xcfd7de, 0xaab3bc, 'helmet', 'tac', 3, 0, 0x6b4a2a, 'mg'),
    C(5600, 'City Police', 'שוטר עירוני', 'Policía urbano', 'Policier', 0x1f2d4d, 0x171f33, 0x111522, 'police', 'light', 0, 1, 0x3a281a, ''),
    C(5800, 'Firefighter', 'כבאי', 'Bombero', 'Pompier', 0x6b5630, 0x57472a, 0xd9c21f, 'fire', 'fire', 0, 1, 0x5a3a20, ''),
    C(6000, 'Field Medic', 'חובש קרבי', 'Médico de campo', 'Infirmier de combat', 0x5d6b52, 0x505c46, 0xd8d5cc, 'helmet', 'medic', 1, 2, 0x1d130c, ''),
    C(6200, 'US Ranger', 'ריינג׳ר אמריקאי', 'Ranger estadounidense', 'Ranger américain', 0x7d7a62, 0x716e58, 0x5c5843, 'helmet', 'plate', 4, 3, 0x0f0b08, 'g'),
    C(6400, 'British Commando', 'קומנדו בריטי', 'Comando británico', 'Commando britannique', 0x566040, 0x4a5337, 0x3b432c, 'beret', 'tac', 1, 0, 0x8a5a2b, 'b'),
    C(6600, 'French Legionnaire', 'לגיונר צרפתי', 'Legionario francés', 'Légionnaire', 0x8c7b55, 0x7d6e4c, 0x5f5338, 'beret', 'tac', 2, 1, 0x241a10, ''),
    C(6800, 'German Jaeger', 'צייד גרמני', 'Cazador alemán', 'Chasseur allemand', 0x5a6148, 0x4d533d, 0x40462f, 'helmet', 'plate', 1, 0, 0xb58b4a, ''),
    C(7000, 'Israeli Paratrooper', 'צנחן ישראלי', 'Paracaidista israelí', 'Parachutiste israélien', 0x5e5f3c, 0x565737, 0x494a2f, 'helmet3', 'plate', 0, 1, 0x1a120b, 'b'),
    C(7200, 'Spanish Marine', 'נחת ספרדי', 'Infante de marina', 'Marine espagnol', 0x6a7458, 0x5d664d, 0x3f4636, 'helmet', 'tac', 4, 2, 0x140e09, ''),
    C(7400, 'Japanese Trooper', 'לוחם יפני', 'Soldado japonés', 'Soldat japonais', 0x586347, 0x4c563d, 0x3a422f, 'helmet', 'tac', 5, 1, 0x0c0a08, ''),
    C(7600, 'Brazilian Scout', 'סייר ברזילאי', 'Explorador brasileño', 'Éclaireur brésilien', 0x3f5a34, 0x34492b, 0x5a4a2c, 'bandana', 'light', 5, 3, 0x0e0b09, ''),
    C(7900, 'Construction Worker', 'פועל בניין', 'Obrero', 'Ouvrier', 0x8a3b2a, 0x3b5273, 0xf07a12, 'hardhat', 'hivis', 0, 2, 0x3a2a1a, 'b'),
    C(8200, 'Cowboy', 'קאובוי', 'Vaquero', 'Cow-boy', 0x8f4b32, 0x3a4a66, 0x5a3820, 'cowboy', 'leather', 0, 1, 0x6a4322, 'b'),
    C(8500, 'Road Biker', 'אופנוען', 'Motero', 'Motard', 0x1b1b1d, 0x2a2e38, 0x141414, 'bandana', 'leather', 0, 1, 0x1c1410, 'bg'),
    C(9000, 'Forest Hunter', 'צייד יער', 'Cazador del bosque', 'Chasseur', 0x6b4f2c, 0x4a3d28, 0xc75a14, 'fur', 'light', 1, 0, 0x4a2f18, 'b'),
    C(12000, 'SWAT Officer', 'לוחם ימ"מ', 'Agente SWAT', 'Agent du SWAT', 0x20232a, 0x1b1e24, 0x14161b, 'helmet3', 'plate', 0, 1, 0x20150d, 'mgs'),
    C(12300, 'Pirate Captain', 'קברניט פיראטים', 'Capitán pirata', 'Capitaine pirate', 0x7a1f1f, 0x1f1b18, 0x2b1a10, 'tricorn', 'leather', 0, 2, 0x14100c, 'bc'),
    C(12600, 'Fighter Pilot', 'טייס קרב', 'Piloto de caza', 'Pilote de chasse', 0x5b6138, 0x555a34, 0x2f3224, 'pilot', 'harness', 0, 0, 0x7a5230, 'm'),
    C(12900, 'Arctic Ranger', 'סייר ארקטי', 'Ranger ártico', 'Ranger arctique', 0xb6322c, 0x39404a, 0xd8d8d2, 'fur', 'tac', 0, 0, 0x8a6a3a, 'g'),
    C(13200, 'Desert Nomad', 'נווד מדבר', 'Nómada del desierto', 'Nomade du désert', 0x9c7a50, 0x6e573a, 0x4e3a24, 'shemagh', 'leather', 2, 3, 0x120d09, 'm'),
    C(13500, 'Urban Mercenary', 'שכיר חרב', 'Mercenario urbano', 'Mercenaire', 0x55585c, 0x3c3f43, 0x2c2e31, 'cap', 'plate', 4, 2, 0x17110b, 'bg'),
    C(13900, 'Navy Diver', 'צולל קומנדו', 'Buzo de la armada', 'Plongeur de combat', 0x101c26, 0x0d171f, 0x1d3340, 'hood', 'harness', 0, 1, 0x20150d, 'g'),
    C(14300, 'Riot Control', 'לוחם פרעות', 'Antidisturbios', 'Anti-émeute', 0x27314a, 0x1d2538, 0x0f1420, 'helmet3', 'armor', 0, 2, 0x1a120b, 's'),
    C(14700, 'Mountain Climber', 'מטפס הרים', 'Alpinista', 'Alpiniste', 0x1f6f8b, 0x2c3138, 0xd9661f, 'hood', 'harness', 0, 0, 0xa06a30, 'bg'),
    C(15100, 'Ghillie Sniper', 'צלף הסוואה', 'Francotirador ghillie', 'Sniper ghillie', 0x4a5530, 0x42492a, 0x353c22, 'ghillie', 'ghillie', 5, 1, 0x20150d, 'm'),
    C(15500, 'Snow Ghillie', 'צלף שלג', 'Francotirador de nieve', 'Sniper des neiges', 0xe3e8ec, 0xd5dce2, 0xbfc7cf, 'ghillie', 'ghillie', 3, 0, 0x5a3a20, 'm'),
    C(15900, 'Hazmat Specialist', 'מומחה חומרים', 'Especialista NBQ', 'Spécialiste NRBC', 0xc9b21c, 0xbba517, 0x2b2b2b, 'gasmask', 'harness', 0, 1, 0x20150d, ''),
    C(16400, 'Bomb Disposal', 'חבלן', 'Artificiero', 'Démineur', 0x4a5238, 0x41482f, 0x353b27, 'helmet3', 'armor', 0, 2, 0x20150d, 'ms'),
    C(16900, 'Viking', 'ויקינג', 'Vikingo', 'Viking', 0x6a4a30, 0x3d2c1e, 0x76706a, 'viking', 'leather', 0, 0, 0xc07a30, 'bcs'),
    C(17400, 'Secret Agent', 'סוכן חשאי', 'Agente secreto', 'Agent secret', 0x14161a, 0x14161a, 0x1c1f25, 'none', 'suit', 0, 1, 0x100c09, 'g'),
    C(18000, 'Astronaut', 'אסטרונאוט', 'Astronauta', 'Astronaute', 0xe8e8e6, 0xdedfdd, 0xc4c6c8, 'space', 'space', 0, 1, 0x20150d, ''),
    C(22000, 'Black Ops', 'כוח שחור', 'Operaciones negras', 'Opérations noires', 0x14151a, 0x111216, 0x1b1d23, 'helmet3', 'plate', 4, 2, 0x0c0a08, 'mgs', 'carbon'),
    C(22500, 'Night Stalker', 'לוחם לילה', 'Acechador nocturno', 'Traqueur nocturne', 0x171c22, 0x12161b, 0x222a30, 'balaclava', 'plate', 0, 1, 0x0c0a08, 'n', 'carbon'),
    C(23000, 'Ninja', "נינג'ה", 'Ninja', 'Ninja', 0x0e0f12, 0x0e0f12, 0x3b0d10, 'ninja', 'light', 0, 1, 0x0c0a08, 'm'),
    C(23500, 'Samurai', 'סמוראי', 'Samurái', 'Samouraï', 0x5a1418, 0x22161a, 0x7a1b1b, 'kabuto', 'samurai', 0, 1, 0x0c0a08, 's'),
    C(24000, 'Crusader Knight', 'אביר צלבני', 'Caballero cruzado', 'Chevalier croisé', 0x9aa0a6, 0x8a9096, 0xd8d4c8, 'knight', 'knight', 0, 1, 0x20150d, 'cs', 'metal'),
    C(24500, 'Black Knight', 'האביר השחור', 'Caballero negro', 'Chevalier noir', 0x2a2c31, 0x222429, 0x17181c, 'knight', 'knight', 0, 1, 0x20150d, 'cs', 'metal'),
    C(25000, 'Cyber Soldier', 'לוחם סייבר', 'Cibersoldado', 'Cybersoldat', 0x26303a, 0x1f2830, 0x3a4754, 'robot', 'armor', 4, 1, 0x20150d, 's', 'neon'),
    C(25500, 'Combat Robot', 'רובוט קרבי', 'Robot de combate', 'Robot de combat', 0x8b929a, 0x7a8188, 0x5b636b, 'robot', 'armor', 0, 1, 0x20150d, 's', 'metal'),
    C(26000, 'Lava Warrior', 'לוחם לבה', 'Guerrero de lava', 'Guerrier de lave', 0x2a1510, 0x1e100d, 0x50180a, 'viking', 'armor', 0, 2, 0xd0400a, 'bsn', 'lava'),
    C(26500, 'Ice Commander', 'מפקד הקרח', 'Comandante de hielo', 'Commandant des glaces', 0x9ccbe0, 0x7fb0c8, 0x5c93b4, 'helmet3', 'armor', 3, 0, 0xe8e8f0, 'sncm', 'ice'),
    C(27000, 'Neon Hacker', 'האקר ניאון', 'Hacker neón', 'Hacker néon', 0x1a1030, 0x140c26, 0x241644, 'hood', 'light', 0, 1, 0x30e0d0, 'gn', 'neon'),
    C(27500, 'Golden Samurai', 'סמוראי זהב', 'Samurái dorado', "Samouraï d'or", 0xc9992b, 0x2a1b10, 0xe0b23c, 'kabuto', 'samurai', 0, 1, 0x0c0a08, 'sc', 'gold'),
    C(28000, 'Gold Soldier', 'לוחם זהב', 'Soldado de oro', "Soldat d'or", 0xd4a32e, 0xb98a22, 0xe8bd45, 'helmet3', 'plate', 0, 1, 0x3a281a, 'gs', 'gold'),
    C(28500, 'Royal Guardian', 'שומר המלכות', 'Guardián real', 'Gardien royal', 0x1b2a6b, 0x141f4d, 0xd8b048, 'crown', 'knight', 0, 2, 0x20150d, 'bcs', 'gold'),
    C(29000, 'Titan Mech', 'טיטאן', 'Titán mecánico', 'Titan mécanique', 0x6b3a22, 0x4a4f55, 0xb35a1e, 'robot', 'armor', 0, 1, 0x20150d, 'sn', 'metal'),
    C(30000, 'Diamond Soldier', 'לוחם יהלום', 'Soldado de diamante', 'Soldat de diamant', 0xbfeaf5, 0x9fd6ea, 0xe4fbff, 'helmet3', 'armor', 0, 1, 0xf0f0f0, 'sgc', 'diamond'),
  ];
  /* every character owns a unique permanent rifle, strength follows price */
  const PERM = CHARS.map((c, i) => {
    const tier = c.price === 0 ? 0 : c.price < 10000 ? 1 : c.price < 20000 ? 2 : 3, t = Math.max(0, c.price - 5000) / 25000;
    const d = tier === 0 ? 13 : Math.round((16 + 19 * t + (i % 3) * .1) * 10) / 10;
    const skin = c.finish === 'gold' ? 'gold' : c.finish === 'ice' || c.finish === 'diamond' ? 'ice' : c.finish === 'neon' || (tier === 3 && i % 3 === 0) ? 'laser' : tier === 3 ? (i % 2 ? 'gold' : 'carbon') : '';
    return W(d, tier === 0 ? 4 : Math.round((5.8 + 4.2 * t + (i % 4) * .08) * 100) / 100, tier === 0 ? 20 : 26 + tier * 4 + i % 5, tier === 0 ? 2.5 : Math.round((2.3 - t + (i % 3) * .03) * 100) / 100,
      [.028, .02, .012, .007][tier], [1.2, .9, .6, .25][tier], { model: 'perm', tier, skin, rar: tier === 0 ? 0 : tier === 1 ? 1 : tier === 3 ? 4 : c.price < 15000 ? 2 : 3, zoom: [1.35, 1.5, 3, 3.5][tier], code: tier ? ['', 'KR', 'MX', 'ZV'][tier] + '-' + (100 + i * 7) : 'R-1', color: c.shirt, accent: c.vest, v: i });
  });
  const POTS = { small: { slot: 5, hp: 25 }, big: { slot: 5, hp: 100 }, medkit: { slot: 5, hp: 100, sh: 100 }, speed: { slot: 5, speed: 10 }, shield: { slot: 6, sh: 50 }, jump: { slot: 6, jump: 10 } };
  function weaponSpec(key, char, lvl) { return key === 'perm' ? PERM[char] : key === 'grow' ? GROW[lvl] : WEAPONS[key]; }

  /* ---- vehicles. seats are [x, height, z] in vehicle space, seat 0 drives ---- */
  const VH = (cat, seats, speed, accel, turn, hp, off, hw, hl, h, color, armor) => ({ cat, seats, speed, accel, turn, hp, off, hw, hl, h, color, armor: armor || 1, closed: cat === 'tank' || cat === 'armored' });
  const CAR2 = [[.36, -.28, -.2], [-.36, -.28, -.2]], PICK = [[.4, .18, .22], [-.4, .18, .22]], TANK = [[.35, .3, .5], [-.35, .6, -.3]];
  const VEHICLES = {
    buggy: VH('buggy', [[.3, .05, -.22], [-.3, .05, -.22]], 30, 15, 2.1, 300, .98, 1.25, 1.75, 1.8, 0xcc1f14),
    h2r: VH('moto', [[0, .18, -.34]], 46, 24, 2.2, 240, .55, .45, 1.2, 1.35, 0xa9afb6),
    dirtbike: VH('moto', [[0, .24, -.34]], 29, 17, 2.6, 240, 1, .45, 1.2, 1.35, 0xf2f3f1),
    atv: VH('atv', [[0, .24, -.25]], 25, 14, 2.3, 300, .98, .85, 1.2, 1.4, 0x0f7fc8),
    jeep: VH('jeep', [[.42, .06, -.15], [-.42, .06, -.15], [.42, .06, -1.05], [-.42, .06, -1.05]], 24, 11, 1.8, 600, .92, 1.15, 2.15, 2.0, 0xc4141a),
    sport1: VH('car', CAR2, 37, 17, 2.1, 550, .6, 1.02, 2.25, 1.5, 0xc9e21e),
    sport2: VH('car', CAR2, 38, 18, 2.1, 550, .6, 1.02, 2.22, 1.5, 0xd9a90c),
    sport3: VH('car', CAR2, 38, 17, 2.0, 550, .6, 1.04, 2.3, 1.45, 0xb5060f),
    sport4: VH('car', CAR2, 40, 19, 2.3, 500, .58, 1.06, 2.25, 1.45, 0x27a9ee),
    sport5: VH('car', CAR2, 42, 18, 2.0, 600, .58, 1.08, 2.28, 1.4, 0x0a6cf0),
    sport6: VH('car', CAR2, 35, 17, 2.0, 600, .64, 1.02, 2.25, 1.5, 0xd01010),
    vintage: VH('car', [[.4, -.12, -.15], [-.4, -.12, -.15]], 23, 8, 1.6, 550, .65, 1.05, 2.65, 1.55, 0x8fb6d6),
    pickup1: VH('pickup', PICK, 25, 10, 1.6, 1000, .85, 1.3, 2.75, 2.1, 0xeef0f1),
    pickup2: VH('pickup', PICK, 24, 10, 1.75, 950, .92, 1.15, 2.5, 2.1, 0xc6b797),
    armored: VH('armored', [[.45, .7, 1.7], [-.45, .7, 1.7], [.45, .7, -.7], [-.45, .7, -.7]], 16, 6, 1.35, 1700, .85, 1.35, 3.0, 2.8, 0xc2ae7c, .5),
    tank1: VH('tank', TANK, 12, 5, 1.1, 2400, 1, 1.9, 3.35, 2.5, 0x93856a, .25),
    tank2: VH('tank', TANK, 11, 5, 1.0, 2600, 1, 1.95, 3.45, 2.6, 0x626650, .25),
  };
  const seatPos = (v, i) => { const s = VEHICLES[v.type].seats[i], c = Math.cos(v.yaw), n = Math.sin(v.yaw); return { x: v.x + c * s[0] + n * s[2], y: v.y + s[1], z: v.z - n * s[0] + c * s[2] }; };
  /* distance along a ray to a vehicle's body box, or -1 */
  function rayVehicle(v, o, d, max) {
    const t = VEHICLES[v.type], c = Math.cos(v.yaw), n = Math.sin(v.yaw), rx = o[0] - v.x, rz = o[2] - v.z;
    const a = [rx * c - rz * n, o[1] - v.y, rx * n + rz * c], b = [d[0] * c - d[2] * n, d[1], d[0] * n + d[2] * c], lo = [-t.hw, .15, -t.hl], hi = [t.hw, t.h, t.hl];
    let t0 = 0, t1 = max;
    for (let i = 0; i < 3; i++) { const inv = 1 / (b[i] || 1e-9), p = (lo[i] - a[i]) * inv, q = (hi[i] - a[i]) * inv; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
    return t1 >= t0 && t0 < max ? t0 : -1;
  }

  /* ---- world generation ---- */
  const BIOMES = ['green', 'desert', 'snow', 'jungle', 'autumn'];
  function genMap(seed) {
    const R = rng(seed), biome = BIOMES[seed % 5];
    const perm = new Float32Array(65536); for (let i = 0; i < 65536; i++) perm[i] = R();
    const vn = (x, z) => { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf); const g = (a, b) => perm[((a & 255) << 8) | (b & 255)]; return lerp(lerp(g(xi, zi), g(xi + 1, zi), u), lerp(g(xi, zi + 1), g(xi + 1, zi + 1), u), v); };
    const fbm = (x, z) => vn(x, z) * .55 + vn(x * 2.1, z * 2.1) * .28 + vn(x * 4.3, z * 4.3) * .12 + vn(x * 9, z * 9) * .05;
    const mountains = [], a0 = R() * 6.28;
    for (let i = 0; i < 3; i++) { const a = a0 + i * 2.09 + R() * .7, r = 250 + R() * 220; mountains.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, r: 100 + R() * 60, h: 55 + R() * 45 }); }
    const H = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * STEP - HALF, z = j * STEP - HALF, rr = Math.hypot(x, z) / HALF + (fbm(x / 180 + 7, z / 180) - .5) * .3, land = smooth(.97, .8, rr);
      let m = 0; for (const mt of mountains) { const d = Math.hypot(x - mt.x, z - mt.z) / mt.r; if (d < 2) m += mt.h * Math.exp(-d * d * 1.6) * (.7 + .6 * fbm(x / 45, z / 45)); }
      H[j * N + i] = land * (3 + fbm(x / 210, z / 210) * 17 + m) - (1 - land) * 9;
    }
    const gridH = (x, z) => { const fx = clamp((x + HALF) / STEP, 0, N - 1.001), fz = clamp((z + HALF) / STEP, 0, N - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1]; return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); };
    const each = (x0, z0, x1, z1, fn) => { for (let j = Math.max(0, Math.floor((z0 + HALF) / STEP)); j <= Math.min(N - 1, Math.ceil((z1 + HALF) / STEP)); j++) for (let i = Math.max(0, Math.floor((x0 + HALF) / STEP)); i <= Math.min(N - 1, Math.ceil((x1 + HALF) / STEP)); i++) fn(j * N + i, i * STEP - HALF, j * STEP - HALF); };
    const segD = (px, pz, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return [Math.hypot(px - a.x - dx * t, pz - a.z - dz * t), t]; };

    /* river from a mountain down to the sea */
    const src = mountains[0], ra = Math.atan2(src.z, src.x) + (R() - .5) * 2.4 + 3.14, river = [{ x: src.x * .75, z: src.z * .75 }];
    for (let i = 1; i <= 16; i++) { const p = river[i - 1], a = ra + Math.sin(i * .9 + a0) * .6; river.push({ x: p.x + Math.cos(a) * 70, z: p.z + Math.sin(a) * 70 }); if (Math.hypot(river[i].x, river[i].z) > 790) break; }
    const riverDist = (x, z) => { let m = 1e9; for (let i = 1; i < river.length; i++) m = Math.min(m, segD(x, z, river[i - 1], river[i])[0]); return m; };

    /* towns */
    const towns = [];
    for (let tries = 0; towns.length < 8 && tries < 4000; tries++) {
      const x = (R() - .5) * 1150, z = (R() - .5) * 1150;
      if (Math.hypot(x, z) > 560 || riverDist(x, z) < 105 || towns.some(t => Math.hypot(t.x - x, t.z - z) < 220) || mountains.some(m => Math.hypot(m.x - x, m.z - z) < m.r + 30)) continue;
      towns.push({ x: Math.round(x), z: Math.round(z), y: Math.round(clamp(gridH(x, z), 4, 16) * 10) / 10 });
    }
    for (const t of towns) each(t.x - 120, t.z - 120, t.x + 120, t.z + 120, (k, x, z) => { const d = Math.max(Math.abs(x - t.x), Math.abs(z - t.z)); H[k] = lerp(t.y, H[k], smooth(60, 112, d)); });

    /* roads join the towns */
    const roads = [], bridges = [], linked = towns.slice(0, 1), rest = towns.slice(1), pairs = [];
    while (rest.length) { let best; for (const a of linked) for (const b of rest) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (!best || d < best[0]) best = [d, a, b]; } pairs.push([best[1], best[2]]); linked.push(best[2]); rest.splice(rest.indexOf(best[2]), 1); }
    if (towns.length > 3) pairs.push([towns[towns.length - 1], towns[1]]);
    for (const [a, b] of pairs) {
      const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(len / 12), bend = (R() - .5) * 90, pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n, o = Math.sin(t * Math.PI) * bend; pts.push({ x: lerp(a.x, b.x, t) - (b.z - a.z) / len * o, z: lerp(a.z, b.z, t) + (b.x - a.x) / len * o }); }
      for (const p of pts) p.y = Math.max(2.5, gridH(p.x, p.z));
      for (let k = 0; k < 6; k++) for (let i = 1; i < n; i++) pts[i].y = (pts[i - 1].y + pts[i].y * 2 + pts[i + 1].y) / 4;
      for (let i = 1; i <= n; i++) { const p = pts[i - 1], q = pts[i]; each(Math.min(p.x, q.x) - 18, Math.min(p.z, q.z) - 18, Math.max(p.x, q.x) + 18, Math.max(p.z, q.z) + 18, (k, x, z) => { const [d, t] = segD(x, z, p, q); if (d < 17) H[k] = lerp(lerp(p.y, q.y, t), H[k], smooth(6, 17, d)); }); }
      roads.push(pts);
    }
    /* carve the river, then span it with bridges */
    for (let i = 1; i < river.length; i++) { const a = river[i - 1], b = river[i]; each(Math.min(a.x, b.x) - 40, Math.min(a.z, b.z) - 40, Math.max(a.x, b.x) + 40, Math.max(a.z, b.z) + 40, (k, x, z) => { const d = segD(x, z, a, b)[0]; if (d < 36 && H[k] > -3) H[k] = lerp(-2.6, H[k], smooth(8, 36, d)); }); }
    const boxes = [], deco = [];
    const box = (x0, y0, z0, x1, y1, z1, m) => boxes.push([x0, y0, z0, x1, y1, z1, m]);
    for (const pts of roads) {
      const fine = []; for (let i = 1; i < pts.length; i++) for (let k = 0; k < 6; k++) { const a = pts[i - 1], b = pts[i], t = k / 6; fine.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }); }
      let s = -1;
      for (let i = 0; i < fine.length; i++) {
        const wet = riverDist(fine[i].x, fine[i].z) < 37;
        if (wet && s < 0) s = i;
        if (!wet && s >= 0) {
          const A = fine[Math.max(0, s - 2)], B = fine[Math.min(fine.length - 1, i + 1)], L = Math.hypot(B.x - A.x, B.z - A.z), m = Math.ceil(L / 2);
          for (let k = 0; k <= m; k++) { const t = k / m, x = lerp(A.x, B.x, t), z = lerp(A.z, B.z, t), y = lerp(A.y, B.y, t) + .12; box(x - 3, y - .5, z - 3, x + 3, y, z + 3, 'none'); }
          bridges.push({ ax: A.x, ay: A.y + .12, az: A.z, bx: B.x, by: B.y + .12, bz: B.z }); s = -1;
        }
      }
    }

    /* buildings */
    const buildings = [], roofs = [], lootPts = [], cars = [], signs = [];
    function wall(ax, fixed, from, to, y, h, th, holes, mat, glass) {
      const put = (a, b, y0, y1) => { if (b - a < .02 || y1 - y0 < .02) return; if (ax === 'x') box(a, y0, fixed - th / 2, b, y1, fixed + th / 2, mat); else box(fixed - th / 2, y0, a, fixed + th / 2, y1, b, mat); };
      let cur = from;
      for (const o of holes.sort((p, q) => p.a - q.a)) { put(cur, o.a, y, y + h); put(o.a, o.b, y, y + o.y0); put(o.a, o.b, y + o.y1, y + h); if (o.win && glass) deco.push({ t: 'window', ax, f: fixed, a: o.a, b: o.b, y0: y + o.y0, y1: y + o.y1 }); cur = o.b; }
      put(cur, to, y, y + h);
    }
    function winHoles(from, to, avoid) { const res = [], n = Math.floor((to - from) / 3.4); for (let i = 0; i < n; i++) { const c = from + (i + .5) * (to - from) / n; if (avoid && Math.abs(c - avoid) < 2.2) continue; res.push({ a: c - .75, b: c + .75, y0: 1, y1: 2.3, win: true }); } return res; }
    function building(type, cx, cz, w, d, floors, y, mat) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, fh = type === 'warehouse' ? 6 : 3.2, th = .3;
      buildings.push({ type, x0, x1, z0, z1, y, h: floors * fh, mat });
      box(x0 - .2, y - 1.6, z0 - .2, x1 + .2, y + .05, z1 + .2, 'floor');
      for (let f = 0; f < floors; f++) {
        const fy = y + f * fh;
        for (const [s, fx] of [[0, x0], [1, x1]]) { const holes = winHoles(z0 + .4, z1 - .4, f === 0 ? cz : null); if (f === 0) { const dw = type === 'warehouse' ? 4.5 : type === 'hospital' || type === 'school' ? 3 : 1.6; holes.push({ a: cz - dw / 2, b: cz + dw / 2, y0: 0, y1: type === 'warehouse' ? 4 : 2.45 }); } wall('z', fx, z0, z1, fy, fh, th, holes.filter(o => o.y0 === 0 || f > 0 || Math.abs((o.a + o.b) / 2 - cz) > 2), mat, type !== 'warehouse'); }
        for (const fz of [z0, z1]) wall('x', fz, x0 + .15, x1 - .15, fy, fh, th, type === 'warehouse' ? [{ a: cx - 1, b: cx + 1, y0: 0, y1: 2.6 }] : winHoles(x0 + 1, x1 - 1), mat, type !== 'warehouse');
        if (f < floors - 1) { /* stairs and the slab above with a stair well */
          const even = f % 2 === 0, sz0 = even ? z0 + .2 : z1 - 1.8, sz1 = sz0 + 1.6, run = 5, sx = x0 + 1.3, steps = 11;
          for (let s = 0; s < steps; s++) { const k = even ? s : steps - 1 - s; box(sx + k * run / steps, fy, sz0, sx + (k + 1) * run / steps, fy + (s + 1) * fh / steps, sz1, 'stair'); }
          const hy0 = fy + fh - .2, hy1 = fy + fh, hx0 = even ? sx : sx, hx1 = sx + run;
          box(x0, hy0, z0, hx0, hy1, z1, 'floor'); box(hx1, hy0, z0, x1, hy1, z1, 'floor'); box(hx0, hy0, z0, hx1, hy1, sz0, 'floor'); box(hx0, hy0, sz1, hx1, hy1, z1, 'floor');
        }
        const n = w * d > 250 ? 3 : 1; for (let k = 0; k < n; k++) lootPts.push({ x: cx + (R() - .3) * (w * .45), y: fy + .1, z: cz + (R() - .5) * (d - 5) });
        if (type === 'house' || type === 'school' || type === 'hospital') { const tx = x1 - 2.2, tz = z0 + 1.2; box(tx - .7, fy + .7, tz - .5, tx + .7, fy + .82, tz + .5, 'wood'); deco.push({ t: 'legs', x: tx, y: fy, z: tz }); box(x1 - 2.4, fy, z1 - 1.5, x1 - .35, fy + .5, z1 - .35, type === 'hospital' ? 'bed' : 'fabric'); }
      }
      const top = y + floors * fh;
      box(x0 - .25, top - .15, z0 - .25, x1 + .25, top + .15, z1 + .25, 'roof');
      if (type === 'house') roofs.push({ x: cx, z: cz, w: w + .9, d: d + .9, y: top + .15, h: Math.min(2.6, d * .26) });
      else for (const [a, b, c, e] of [[x0, z0, x1, z0 + .25], [x0, z1 - .25, x1, z1], [x0, z0, x0 + .25, z1], [x1 - .25, z0, x1, z1]]) box(a, top, b, c, top + .8, e, mat);
      if (type === 'hospital') signs.push({ t: 'cross', x: x0 - .2, y: top - 1.4, z: cz });
      if (type === 'school') signs.push({ t: 'school', x: x0 - .2, y: top - 1.0, z: cz });
      if (type === 'warehouse') for (let i = 0; i < 9; i++) { const px = cx + (R() - .5) * (w - 4), pz = cz + (i % 2 ? -1 : 1) * (2.6 + R() * (d / 2 - 4)), s = 1 + R() * .5; box(px - s / 2, y, pz - s / 2, px + s / 2, y + s, pz + s / 2, 'crate'); }
    }
    const WALLS = ['brick', 'plaster', 'concrete', 'plaster2', 'brick2'];
    const specials = ['school', 'hospital', 'warehouse', 'gas', 'warehouse', 'gas', 'tall', 'gas'];
    towns.forEach((t, ti) => {
      const city = ti < 3, lots = [];
      for (const lx of [-36, -14, 14, 36]) for (const lz of [-36, -14, 14, 36]) lots.push([lx, lz, R()]);
      lots.sort((a, b) => a[2] - b[2]);
      const big = specials[ti];
      const bx = t.x + 26, bz = t.z + 26;
      if (big === 'school') building('school', bx, bz, 30, 17, 2, t.y, 'brick2');
      if (big === 'hospital') building('hospital', bx, bz, 26, 17, 3, t.y, 'plaster');
      if (big === 'warehouse') building('warehouse', bx, bz, 30, 20, 1, t.y, 'metal');
      if (big === 'tall') building('tall', bx, bz, 16, 14, 7, t.y, 'concrete');
      if (big === 'gas') {
        building('shop', bx + 9, bz, 9, 12, 1, t.y, 'plaster2');
        box(bx - 11, t.y + 4.2, bz - 7, bx + 1, t.y + 4.8, bz + 7, 'canopy');
        for (const [px, pz] of [[-10, -6], [-10, 6], [0, -6], [0, 6]]) box(bx + px - .2, t.y, bz + pz - .2, bx + px + .2, t.y + 4.2, bz + pz + .2, 'concrete');
        for (const pz of [-2.5, 2.5]) { box(bx - 5.5, t.y, bz + pz - .35, bx - 4.5, t.y + 1.6, bz + pz + .35, 'pump'); }
        signs.push({ t: 'fuel', x: bx - 11.1, y: t.y + 4.5, z: bz });
        lootPts.push({ x: bx - 2, y: t.y + .1, z: bz });
      }
      let placed = 0;
      for (const [lx, lz] of lots) {
        if (lx > 0 && lz > 0) continue; if (placed >= (city ? 10 : 8)) break; placed++;
        const x = t.x + lx, z = t.z + lz;
        if (city && placed <= 3) building('tall', x, z, 13 + (R() * 4 | 0), 11 + (R() * 3 | 0), 4 + (R() * 3 | 0), t.y, R() < .5 ? 'concrete' : 'brick');
        else building('house', x, z, 9 + (R() * 4 | 0), 8 + (R() * 3 | 0), R() < .45 ? 2 : 1, t.y, WALLS[R() * WALLS.length | 0]);
      }
      for (let i = 0; i < 6; i++) { const along = i % 2, o = (R() - .5) * 90, x = t.x + (along ? o : 3.2 * (i < 3 ? 1 : -1)), z = t.z + (along ? 3.2 * (i < 3 ? 1 : -1) : o); cars.push({ x, y: t.y, z, rot: along ? 1 : 0, color: R() * 6 | 0, wreck: R() < .4 }); }
      for (let i = 0; i < 14; i++) { const x = t.x + (R() - .5) * 100, z = t.z + (R() - .5) * 100; if (buildings.some(b => x > b.x0 - 1.5 && x < b.x1 + 1.5 && z > b.z0 - 1.5 && z < b.z1 + 1.5)) continue; if (i < 7) box(x - .55, t.y, z - .55, x + .55, t.y + 1.1, z + .55, 'crate'); lootPts.push({ x: x + 1.3, y: t.y + .1, z }); }
    });
    for (const c of cars) { const hw = c.rot ? 2.1 : 1, hd = c.rot ? 1 : 2.1; box(c.x - hw, c.y, c.z - hd, c.x + hw, c.y + 1.35, c.z + hd, 'none'); }

    /* nature */
    const trees = [], rocks = [];
    const nearRoad = (x, z, m) => roads.some(p => { for (let i = 2; i < p.length; i += 2) if (segD(x, z, p[i - 2], p[i])[0] < m) return true; return false; });
    const clearOfTowns = (x, z, r) => !towns.some(t => Math.abs(t.x - x) < r && Math.abs(t.z - z) < r);
    const treeGoal = { green: 2600, desert: 900, snow: 2200, jungle: 4000, autumn: 2600 }[biome];
    for (let i = 0; trees.length < treeGoal && i < treeGoal * 6; i++) {
      const x = (R() - .5) * 1500, z = (R() - .5) * 1500, y = gridH(x, z);
      if (y < 1.6 || y > 55 || vn(x / 60 + 30, z / 60) < .42 || !clearOfTowns(x, z, 62) || nearRoad(x, z, 9)) continue;
      const s = .75 + R() * .7; trees.push([x, y - .15, z, s, R() * 6.28]); box(x - .3 * s, y - 1, z - .3 * s, x + .3 * s, y + 5 * s, z + .3 * s, 'none');
    }
    for (let i = 0; rocks.length < 700 && i < 4000; i++) {
      const x = (R() - .5) * 1500, z = (R() - .5) * 1500, y = gridH(x, z);
      if (y < -.5 || !clearOfTowns(x, z, 58) || nearRoad(x, z, 8)) continue;
      const s = .4 + R() * R() * 2.6; rocks.push([x, y, z, s, R() * 6.28]); if (s > .7) box(x - s * .75, y - 1, z - s * .75, x + s * .75, y + s * .7, z + s * .75, 'none');
    }
    for (let i = 0; i < 170; i++) { const x = (R() - .5) * 1300, z = (R() - .5) * 1300, y = gridH(x, z); if (y > 1.5 && clearOfTowns(x, z, 60)) lootPts.push({ x, y: y + .1, z }); }

    /* spatial hash of colliders */
    const GN = Math.ceil(SIZE / CELL), grid = new Array(GN * GN);
    const gi = v => clamp(Math.floor((v + HALF) / CELL), 0, GN - 1);
    boxes.forEach(b => { for (let j = gi(b[2]); j <= gi(b[5]); j++) for (let i = gi(b[0]); i <= gi(b[3]); i++) (grid[j * GN + i] || (grid[j * GN + i] = [])).push(b); });
    const near = (x, z, r, out) => { out.length = 0; for (let j = gi(z - r); j <= gi(z + r); j++) for (let i = gi(x - r); i <= gi(x + r); i++) { const c = grid[j * GN + i]; if (c) for (const b of c) if (out.indexOf(b) < 0) out.push(b); } return out; };
    const tmp = [];
    /* move an upright body; e={x,y,z,vy,ground} */
    function move(e, dx, dz, dt, height, gravity) {
      const r = .38, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .25));
      height = height || 1.8;
      near(e.x + dx / 2, e.z + dz / 2, Math.hypot(dx, dz) + 1.5, tmp);
      const hit = (x, y, z) => { for (const b of tmp) if (x + r > b[0] && x - r < b[3] && z + r > b[2] && z - r < b[5] && y + height > b[1] && y + .02 < b[4]) return b; return null; };
      for (let s = 0; s < n; s++) for (const ax of [0, 1]) {
        const nx = e.x + (ax ? 0 : dx / n), nz = e.z + (ax ? dz / n : 0), b = hit(nx, e.y, nz);
        if (!b) { e.x = nx; e.z = nz; }
        else if (b[4] - e.y <= .55 && !hit(nx, b[4] + .001, nz)) { e.x = nx; e.z = nz; e.y = b[4] + .001; }
      }
      e.vy -= (gravity === undefined ? 22 : gravity) * dt;
      let ny = e.y + e.vy * dt; const was = e.ground; e.ground = false;
      let floor = gridH(e.x, e.z);
      for (const b of tmp) if (e.x + r > b[0] && e.x - r < b[3] && e.z + r > b[2] && e.z - r < b[5]) {
        if (b[4] <= e.y + .3 && b[4] > floor) floor = b[4];
        if (e.vy > 0 && b[1] >= e.y + height - .1 && ny + height > b[1]) { ny = b[1] - height; e.vy = 0; }
      }
      if (ny <= floor || (was && e.vy <= 0 && ny - floor < .45)) { ny = floor; e.vy = 0; e.ground = true; }
      e.y = ny; e.x = clamp(e.x, -HALF + 2, HALF - 2); e.z = clamp(e.z, -HALF + 2, HALF - 2);
    }
    /* distance to first solid thing along a unit ray */
    function ray(ox, oy, oz, dx, dy, dz, max) {
      let best = max;
      const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
      let i = gi(ox), j = gi(oz); const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
      let tx = ((i + (dx > 0 ? 1 : 0)) * CELL - HALF - ox) * ix, tz = ((j + (dz > 0 ? 1 : 0)) * CELL - HALF - oz) * iz, t = 0;
      const sx = Math.abs(CELL * ix), sz = Math.abs(CELL * iz);
      while (t < best && i >= 0 && j >= 0 && i < GN && j < GN) {
        const c = grid[j * GN + i];
        if (c) for (const b of c) {
          let a = (b[0] - ox) * ix, e = (b[3] - ox) * ix, lo = Math.min(a, e), hi = Math.max(a, e);
          a = (b[1] - oy) * iy; e = (b[4] - oy) * iy; lo = Math.max(lo, Math.min(a, e)); hi = Math.min(hi, Math.max(a, e));
          a = (b[2] - oz) * iz; e = (b[5] - oz) * iz; lo = Math.max(lo, Math.min(a, e)); hi = Math.min(hi, Math.max(a, e));
          if (hi >= Math.max(lo, 0) && lo < best) best = Math.max(0, lo);
        }
        if (tx < tz) { t = tx; tx += sx; i += si; } else { t = tz; tz += sz; j += sj; }
      }
      for (let s = 2, prev = 0; prev < best; prev = s, s += 2.5) {
        const q = Math.min(s, best);
        if (oy + dy * q < gridH(ox + dx * q, oz + dz * q)) { let lo = prev, hi = q; for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (oy + dy * m < gridH(ox + dx * m, oz + dz * m)) hi = m; else lo = m; } return lo; }
        if (q >= best) break;
      }
      return best;
    }
    /* vehicle spawns: every type appears at least once, common ones more often */
    const vehicles = [];
    {
      const Q = rng(seed ^ 0x77aa), shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Q() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
      const spots = [];
      for (const t of towns) spots.push([t.x - 4, t.z - 52, 0], [t.x + 52, t.z + 3, 1.57], [t.x - 52, t.z - 4, 1.57], [t.x + 5, t.z + 52, 0]);
      shuffle(spots);
      for (let i = 0; i < 400; i++) { const p = roads.length && roads[Q() * roads.length | 0]; if (p) { const k = Q() * p.length | 0; spots.push([p[k].x + 7, p[k].z + 7, Q() * 6.28]); } else spots.push([(Q() - .5) * 900, (Q() - .5) * 900, Q() * 6.28]); }
      const types = shuffle(Object.keys(VEHICLES)).concat(['buggy', 'atv', 'dirtbike', 'jeep', 'pickup1', 'sport1', 'h2r', 'atv', 'dirtbike', 'jeep', 'pickup2']);
      const blocked = (x, z, r) => { const y = gridH(x, z); if (y < 1.5 || y > 45) return true; near(x, z, r, tmp); return tmp.some(b => x + r > b[0] && x - r < b[3] && z + r > b[2] && z - r < b[5] && b[4] > y + .4 && b[1] < y + 2.5); };
      for (const [x, z, yaw] of spots) {
        if (vehicles.length >= types.length) break;
        const type = types[vehicles.length];
        if (blocked(x, z, VEHICLES[type].hl + .4) || vehicles.some(v => Math.hypot(v.x - x, v.z - z) < 9)) continue;
        vehicles.push({ type, x, z, yaw });
      }
    }
    const roadDist = (x, z) => { let m = 99; for (const p of roads) for (let i = 1; i < p.length; i++) if (Math.abs(p[i].x - x) < 30 && Math.abs(p[i].z - z) < 30) m = Math.min(m, segD(x, z, p[i - 1], p[i])[0]); return m; };
    return { roadDist, seed, biome, H, N, STEP, SIZE, towns, roads, river, bridges, boxes, deco, buildings, roofs, signs, cars, trees, rocks, lootPts, vehicles, mountains, height: gridH, riverDist, move, ray, near };
  }
  return { VEHICLES, seatPos, rayVehicle, SIZE, HALF, rng, clamp, lerp, RARITY, GROW_R, rarMul, dmgOf, WEAPONS, GROW, PERM, CHARS, POTS, ELEMENTS, BIOMES, weaponSpec, genMap };
}
const S = SHARED();
const { WEAPONS, GROW, CHARS, POTS, ELEMENTS, VEHICLES, clamp } = S;
const rollRarity = key => { let r = WEAPONS[key].base; while (r < 4 && Math.random() < .3) r++; return r; };

/* ================= HTTP ================= */
const PORT = +process.env.PORT || 3000, FAST = +process.env.FAST || 1;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/shared.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end('export default (' + SHARED.toString() + ')();'); }
  let file = null;
  if (url === '/' || url === '/index.html') file = path.join(__dirname, 'public', 'index.html');
  else if (url.startsWith('/vendor/')) {
    const base = path.dirname(require.resolve('three')); /* node_modules/three/build */
    if (url === '/vendor/three.module.js') file = path.join(base, 'three.module.js');
    else if (/^\/vendor\/addons\/[\w/]+\.js$/.test(url)) file = path.join(base, '..', 'examples', 'jsm', url.slice(15));
  }
  if (!file) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => { if (err) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data); });
});

/* ================= ROOMS ================= */
const rooms = new Map(); let nextId = 1;
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const cast = (room, o) => { const s = JSON.stringify(o); for (const m of room.members) if (m.ws.readyState === 1) m.ws.send(s); };
const cleanName = n => String(n || '').replace(/[\p{Extended_Pictographic}\p{Cc}\uFE0F\u200D<>]/gu, '').trim().slice(0, 16);
const num = (v, a, b, d) => Number.isFinite(+v) ? clamp(+v, a, b) : d;
const power = m => 10 + num(m.stats.wins, 0, 1e5, 0) * 6 + num(m.stats.kills, 0, 1e6, 0) + num(m.stats.matches, 0, 1e5, 0) * .5;
function assignTeam(room, m) {
  const t = [0, 1].map(k => room.members.filter(o => o !== m && o.team === k)), pw = t.map(a => a.reduce((s, o) => s + power(o), 0));
  if (t[0].length !== t[1].length) m.team = t[0].length < t[1].length ? 0 : 1;
  else m.team = pw[0] === pw[1] ? (Math.random() < .5 ? 0 : 1) : pw[0] < pw[1] ? 0 : 1;
}
/* swap pairs while it lowers the power gap; sizes stay within one */
function balance(list) {
  const sum = k => list.filter(m => m.team === k).reduce((s, m) => s + power(m), 0);
  const size = k => list.filter(m => m.team === k).length;
  while (Math.abs(size(0) - size(1)) > 1) { const big = size(0) > size(1) ? 0 : 1; list.find(m => m.team === big).team = 1 - big; }
  for (let pass = 0; pass < 60; pass++) {
    let gap = Math.abs(sum(0) - sum(1)), best = null;
    for (const a of list.filter(m => m.team === 0)) for (const b of list.filter(m => m.team === 1)) { const g = Math.abs(sum(0) - sum(1) - 2 * (power(a) - power(b))); if (g < gap - .01) { gap = g; best = [a, b]; } }
    /* moving one player across is also allowed while sizes stay within one */
    let mover = null;
    for (const a of list) { const s0 = size(0) + (a.team ? 1 : -1), s1 = list.length - s0, g = Math.abs(sum(0) - sum(1) + (a.team ? 2 : -2) * power(a)); if (Math.abs(s0 - s1) <= 1 && g < gap - .01) { gap = g; mover = a; best = null; } }
    if (mover) mover.team = 1 - mover.team; else if (best) { best[0].team = 1; best[1].team = 0; } else break;
  }
}
function lobbyState(room) {
  cast(room, {
    t: 'lobby', code: room.code, host: room.host, set: room.set,
    members: room.members.map(m => ({ id: m.id, name: m.name, char: m.char, team: room.set.mode === 'coop' ? 0 : m.team, power: Math.round(power(m)) })),
  });
}
function leave(ws) {
  const m = ws.member, room = m && m.room; if (!room) return;
  room.members.splice(room.members.indexOf(m), 1); ws.member = null;
  const g = room.game;
  if (g) { const p = g.players.get(m.id); if (p) { p.ws = null; if (p.alive) g.kill(p, null, 'left'); } }
  if (!room.members.length) { if (g) g.stop(); rooms.delete(room.code); return; }
  if (room.host === m.id) room.host = room.members[0].id;
  if (!room.game) { if (room.set.mode === 'pvp') balance(room.members); lobbyState(room); }
  else cast(room, { t: 'host', host: room.host });
}

const BOT_NAMES = ['Viper', 'Hawk', 'Bison', 'Cobra', 'Falcon', 'Wolf', 'Raven', 'Puma', 'Lynx', 'Shark', 'Jackal', 'Orca', 'Badger', 'Condor', 'Mamba', 'Coyote', 'Panther', 'Rhino', 'Scorpion', 'Gecko', 'Otter', 'Kestrel', 'Moose', 'Dingo', 'Ibex', 'Marlin', 'Osprey', 'Python', 'Tiger', 'Bear'];
const DIFF = { easy: { react: 1.1, err: .075, view: 65, burst: .5 }, normal: { react: .65, err: .042, view: 105, burst: .7 }, hard: { react: .35, err: .022, view: 150, burst: .9 } };
/* wait, shrink, radius, damage per second */
const ZONE = [[60, 45, 420, 1], [35, 35, 230, 2], [30, 30, 120, 4], [25, 25, 55, 7], [20, 25, 4, 12]];
const LOOT_W = [['pistol', 6], ['smg', 14], ['shotgun', 13], ['ar', 16], ['sniper', 7], ['lmg', 7], ['crossbow', 6], ['rocket', 3], ['freeze', 2.4], ['magnet', 2], ['chicken', 2.4], ['portal', 1.6], ['lightning', 2.2], ['banana', 2.4], ['minigun', 1.5], ['laser', 1.6]];
const LOOT_P = [['small', 30], ['big', 9], ['shield', 24], ['speed', 9], ['jump', 8]];
function pick(table) { let s = 0; for (const e of table) s += e[1]; let r = Math.random() * s; for (const e of table) if ((r -= e[1]) <= 0) return e[0]; return table[0][0]; }

/* ================= MATCH ================= */
class Game {
  constructor(room) {
    this.room = room; this.set = room.set; this.teams = room.set.mode !== 'br';
    this.seed = (Math.random() * 1e9) | 0; this.world = S.genMap(this.seed);
    this.t = 0; this.players = new Map(); this.loot = new Map(); this.lootId = 1; this.projs = []; this.portals = new Map(); this.deaths = []; this.over = false;
    const humans = room.members;
    if (room.set.mode === 'pvp') balance(humans);
    for (const m of humans) this.addPlayer(m.id, m.name, m.char, room.set.mode === 'coop' ? 0 : m.team, m.ws);
    let bots = 0;
    if (room.set.mode === 'coop') bots = clamp(room.set.botCount, 1, 30 - humans.length);
    else if (room.set.bots) bots = Math.max(0, room.set.max - humans.length);
    const names = BOT_NAMES.slice().sort(() => Math.random() - .5);
    for (let i = 0; i < bots; i++) {
      let team = 0;
      if (room.set.mode === 'coop') team = 1;
      else if (room.set.mode === 'pvp') { const c = [0, 0]; for (const p of this.players.values()) c[p.team]++; team = c[0] <= c[1] ? 0 : 1; }
      const p = this.addPlayer('b' + (nextId++), names[i % names.length], Math.random() < .7 ? 1 + (Math.random() * 18 | 0) : (Math.random() * 51 | 0), team, null);
      p.bot = { think: Math.random() * .3, target: null, seen: 0, goal: null, stuck: 0, last: [0, 0], side: 1, skip: new Set(), jumpAt: 3 + Math.random() * 20 };
      const town = this.world.towns[(this.teams ? team * 3 + (i % 2) : i) % this.world.towns.length];
      p.bot.drop = { x: town.x + (Math.random() - .5) * 90, z: town.z + (Math.random() - .5) * 90 };
    }
    for (const pt of this.world.lootPts) {
      const r = Math.random();
      if (r < .52) { const k = pick(LOOT_W); this.addLoot({ k: 'w', key: k, r: rollRarity(k), x: pt.x, y: pt.y, z: pt.z, mag: WEAPONS[k].mag, res: WEAPONS[k].mag * 4 }); }
      else if (r < .85) this.addLoot({ k: 'p', key: pick(LOOT_P), x: pt.x, y: pt.y, z: pt.z });
    }
    this.vehicles = this.world.vehicles.map((v, i) => { const T = VEHICLES[v.type]; return { id: i, type: v.type, x: v.x, z: v.z, y: this.world.height(v.x, v.z), yaw: v.yaw, speed: 0, seats: T.seats.map(() => null), hp: T.hp, max: T.hp, dead: false, ty: v.yaw, tp: 0, next: 0, sx: v.x, sz: v.z, syaw: v.yaw, respawnAt: 0 }; });
    const a = Math.random() * 6.28, off = (Math.random() - .5) * 250, c = Math.cos(a), s = Math.sin(a);
    this.plane = { x0: -c * 720 - s * off, z0: -s * 720 + c * off, x1: c * 720 - s * off, z1: s * 720 + c * off, y: 230, dur: 24 / FAST };
    this.zone = { x: 0, z: 0, r: 1150, stage: 0, phase: 'wait', time: ZONE[0][0] / FAST + this.plane.dur, from: null, to: null, dps: 0 };
    this.nextZone(); this.drops = [65 / FAST, 175 / FAST]; this.crates = [];
    const list = [...this.players.values()].map(p => ({ id: p.id, name: p.name, char: p.char, team: p.team, bot: !!p.bot }));
    for (const m of humans) {
      const p = this.players.get(m.id);
      send(m.ws, { t: 'start', seed: this.seed, you: m.id, mode: this.set.mode, host: room.host, players: list, loot: [...this.loot.values()], vehicles: this.vehicles, plane: this.plane, zone: this.zoneMsg() });
      this.sendInv(p);
    }
    this.timer = setInterval(() => { try { this.tick(.05); } catch (e) { console.error(e); } }, 50);
  }
  stop() { clearInterval(this.timer); }
  addPlayer(id, name, char, team, ws) {
    const p = { id, name, char, team, ws, x: 0, y: 230, z: 0, vy: 0, yaw: 0, pitch: 0, fl: 0, ground: false, air: 'plane', hp: 100, sh: 0, alive: true, kills: 0, lvl: 0, slot: 1,
      mags: { perm: S.PERM[char].mag, grow: GROW[0].mag }, inv: [null, null], p5: [], p6: [], frozen: 0, drink: null, speedT: 0, jumpT: 0, veh: null, nextShot: 0, reloadAt: 0, reloadSlot: 0, switchAt: 0, tpAt: 0, hist: [], lastHurt: null, element: ELEMENTS[Math.random() * 4 | 0], portalN: 0, impulse: null, pendingLoot: 0 };
    this.players.set(id, p); return p;
  }
  emit(o) { cast(this.room, o); }
  addLoot(it) { it.id = this.lootId++; this.loot.set(it.id, it); if (this.timer) this.emit({ t: 'loot+', it }); return it; }
  delLoot(id) { this.loot.delete(id); this.emit({ t: 'loot-', id }); }
  sendInv(p) { send(p.ws, { t: 'inv', slot: p.slot, inv: p.inv, p5: p.p5, p6: p.p6, mags: p.mags, lvl: p.lvl, element: p.element, hp: p.hp, sh: p.sh }); }
  spec(p, slot) {
    slot = slot || p.slot;
    if (slot === 1) return S.PERM[p.char]; if (slot === 2) return GROW[p.lvl];
    const it = p.inv[slot - 3]; return it ? WEAPONS[it.key] : null;
  }
  wkey(p) { return p.slot === 1 ? 'perm' : p.slot === 2 ? 'grow' : p.slot <= 4 && p.inv[p.slot - 3] ? p.inv[p.slot - 3].key : ''; }
  rar(p) { return p.slot === 1 ? S.PERM[p.char].rar : p.slot === 2 ? S.GROW_R[p.lvl] : p.inv[p.slot - 3] ? p.inv[p.slot - 3].r : 0; }
  mag(p) { return p.slot === 1 ? p.mags.perm : p.slot === 2 ? p.mags.grow : p.inv[p.slot - 3] ? p.inv[p.slot - 3].mag : 0; }
  setSlot(p, s) {
    if (!p.alive || s === p.slot || s < 1 || s > 4) return;
    p.slot = s; p.switchAt = this.t + .4; p.reloadAt = 0;
  }
  reload(p) {
    const w = this.spec(p); if (!w || p.reloadAt || !p.alive) return;
    const it = p.slot > 2 ? p.inv[p.slot - 3] : null;
    if (this.mag(p) >= w.mag || (it && it.res <= 0)) return;
    p.reloadAt = this.t + w.reload; p.reloadSlot = p.slot; this.emit({ t: 'reload', id: p.id, dur: w.reload });
  }
  finishReload(p) {
    p.reloadAt = 0; if (p.slot !== p.reloadSlot) return;
    const w = this.spec(p); if (!w) return;
    if (p.slot === 1) p.mags.perm = w.mag; else if (p.slot === 2) p.mags.grow = w.mag;
    else { const it = p.inv[p.slot - 3], need = Math.min(w.mag - it.mag, it.res); it.mag += need; it.res -= need; }
    this.sendInv(p);
  }
  usePot(p, slot) {
    const list = slot === 5 ? p.p5 : p.p6;
    if (!p.alive || p.drink || p.air || p.veh !== null || !list.length || p.frozen > this.t) return;
    const key = list[list.length - 1], d = POTS[key];
    if ((d.hp && !d.sh && p.hp >= 100) || (d.sh && !d.hp && p.sh >= 100) || (key === 'medkit' && p.hp >= 100 && p.sh >= 100)) return;
    p.drink = { key, list, end: this.t + 2 }; p.reloadAt = 0; this.emit({ t: 'drink', id: p.id, key });
  }
  finishDrink(p) {
    const { key, list } = p.drink, d = POTS[key]; p.drink = null;
    const i = list.lastIndexOf(key); if (i < 0) return; list.splice(i, 1);
    if (d.hp) p.hp = Math.min(100, p.hp + d.hp); if (d.sh) p.sh = Math.min(100, p.sh + d.sh);
    if (d.speed) p.speedT = this.t + d.speed; if (d.jump) p.jumpT = this.t + d.jump;
    this.emit({ t: 'drank', id: p.id, key }); this.sendInv(p);
  }
  take(p, it) {
    if (it.k === 'p') {
      const list = POTS[it.key].slot === 5 ? p.p5 : p.p6;
      if (list.length >= 3) return false; list.push(it.key); this.delLoot(it.id);
    } else {
      const same = p.inv.findIndex(o => o && o.key === it.key);
      if (same >= 0 && p.inv[same].r >= it.r) { p.inv[same].res = Math.min(WEAPONS[it.key].mag * 8, p.inv[same].res + it.mag + it.res); this.delLoot(it.id); }
      else {
        let i = same >= 0 ? same : p.inv.indexOf(null);
        if (i < 0) i = p.slot === 4 ? 1 : 0;
        const old = p.inv[i];
        p.inv[i] = { key: it.key, mag: it.mag, res: it.res, r: it.r }; this.delLoot(it.id);
        if (old) this.addLoot({ k: 'w', key: old.key, r: old.r, mag: old.mag, res: old.res, x: p.x + Math.sin(p.yaw) * 1.4, y: p.y + .1, z: p.z + Math.cos(p.yaw) * 1.4 });
        if (p.slot === i + 3) { p.switchAt = this.t + .4; p.reloadAt = 0; }
      }
    }
    this.sendInv(p); send(p.ws, { t: 'picked', key: it.key });
    return true;
  }
  interact(p) {
    if (!p.alive || p.air || p.veh !== null) return;
    for (const c of this.crates) if (!c.open && c.y <= c.ground + .1 && Math.hypot(c.x - p.x, c.z - p.z) < 3) {
      c.open = true; this.emit({ t: 'crateOpen', id: c.id });
      const best = ['minigun', 'laser', 'rocket', 'lightning'].sort(() => Math.random() - .5);
      const spill = (o, a) => this.addLoot(Object.assign(o, { x: c.x + Math.cos(a) * 1.7, y: c.ground + .15, z: c.z + Math.sin(a) * 1.7 }));
      for (let i = 0; i < 2; i++) spill({ k: 'w', key: best[i], r: 4, mag: WEAPONS[best[i]].mag, res: WEAPONS[best[i]].mag * 5 }, i * 2);
      spill({ k: 'p', key: 'medkit' }, 4); spill({ k: 'p', key: 'shield' }, 5);
      return;
    }
    let best = null, bd = 2.8;
    for (const it of this.loot.values()) { const d = Math.hypot(it.x - p.x, it.z - p.z); if (d < bd && Math.abs(it.y - p.y) < 1.8) { bd = d; best = it; } }
    if (best) this.take(p, best);
  }
  /* passengers fight with their own weapons; the driver and the tank crew do not */
  isPassenger(p) { return p.veh !== null && p.seat > 0 && VEHICLES[this.vehicles[p.veh].type].cat !== 'tank'; }
  respawnVehicles() {
    for (const v of this.vehicles) {
      if (!v.dead || this.t < v.respawnAt || this.vehicles.some(o => o !== v && !o.dead && Math.hypot(o.x - v.sx, o.z - v.sz) < 5)) continue;
      Object.assign(v, { dead: false, hp: v.max, speed: 0, x: v.sx, z: v.sz, y: this.world.height(v.sx, v.sz), yaw: v.syaw, ty: v.syaw, tp: 0, next: 0, seats: v.seats.map(() => null) });
      this.emit({ t: 'vspawn', id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw });
    }
  }
  canShare(p, o) { return this.teams ? p.team === o.team : !p.bot && !o.bot; }
  vehicleToggle(p) {
    if (!p.alive || p.air) return;
    if (p.veh !== null) return this.leaveVehicle(p);
    let best = null, bd = 1e9;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (v.dead || d > VEHICLES[v.type].hl + 1.8 || d >= bd || Math.abs(v.y - p.y) > 3 || v.seats.indexOf(null) < 0) continue;
      if (v.seats.some(id => id && !this.canShare(p, this.players.get(id)))) continue;
      best = v; bd = d;
    }
    if (!best) return;
    const seat = best.seats.indexOf(null);
    best.seats[seat] = p.id; p.veh = best.id; p.seat = seat; p.drink = null; p.reloadAt = 0;
    this.emit({ t: 'veh', id: p.id, v: best.id, seat });
  }
  unseat(p) { const v = this.vehicles[p.veh]; if (v.seats[p.seat] === p.id) v.seats[p.seat] = null; if (p.seat === 0) v.speed = 0; p.veh = null; return v; }
  leaveVehicle(p) {
    const seat = p.seat, v = this.unseat(p), T = VEHICLES[v.type], c = Math.cos(v.yaw), n = Math.sin(v.yaw);
    const sx = T.seats[seat][0] < 0 ? -1 : 1, side = T.hw + .8, back = T.hl + .8, y = v.y + 1;
    const spots = [[c * side * sx, -n * side * sx], [-c * side * sx, n * side * sx], [-n * back, -c * back], [n * back, c * back]];
    const s = spots.find(([x, z]) => { const l = Math.hypot(x, z); return this.world.ray(v.x, y, v.z, x / l, 0, z / l, l) >= l; }) || [0, 0];
    p.x = v.x + s[0]; p.z = v.z + s[1]; p.y = Math.max(v.y, this.world.height(p.x, p.z)) + (s[0] || s[1] ? .1 : T.h); p.vy = 0;
    this.emit({ t: 'veh', id: p.id, v: null, x: p.x, y: p.y, z: p.z });
  }
  /* nobody on your side may damage a vehicle you or a teammate is riding */
  friendlyVehicle(by, v) { return v.seats.some(id => id && (id === by.id || !this.enemy(by, this.players.get(id)))); }
  hitVehicle(from, o, d, max, ofVeh, skip) {
    let best = null;
    for (const v of this.vehicles) {
      if (v.dead || v.id === skip || v.id === ofVeh || this.friendlyVehicle(from, v)) continue;
      const t = S.rayVehicle(v, o, d, best ? best.t : max); if (t >= 0) best = { v, t };
    }
    return best;
  }
  damageVehicle(v, amt, by) {
    if (v.dead || this.over) return;
    amt = Math.max(1, Math.round(amt)); v.hp -= amt;
    if (by) send(by.ws, { t: 'vhit', id: v.id, dmg: amt, hp: Math.max(0, v.hp) });
    if (v.hp <= 0) this.explodeVehicle(v, by);
  }
  explodeVehicle(v, by) {
    v.dead = true; v.hp = 0; v.speed = 0; v.respawnAt = this.t + 45;
    this.emit({ t: 'vboom', id: v.id, x: v.x, y: v.y, z: v.z });
    const riders = v.seats.filter(Boolean).map(id => this.players.get(id));
    for (const q of riders) { this.leaveVehicle(q); this.damage(q, 90, by || null, 'vboom'); }
    for (const q of this.players.values()) {
      const d = Math.hypot(q.x - v.x, q.y - v.y, q.z - v.z);
      if (!q.alive || q.air === 'plane' || q.veh !== null || riders.includes(q) || d > 7.5 || (by && q !== by && !this.enemy(by, q))) continue;
      this.push(q, (q.x - v.x) / (d || 1) * 10, 6, (q.z - v.z) / (d || 1) * 10);
      this.damage(q, 80 * clamp(1.2 - d / 7.5, .2, 1), by || null, 'vboom');
    }
    for (const o of this.vehicles) if (o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 7.5 && !(by && this.friendlyVehicle(by, o))) this.damageVehicle(o, 180, by);
  }
  shell(p, d) {
    if (p.veh === null || !p.alive) return;
    const v = this.vehicles[p.veh];
    if (VEHICLES[v.type].cat !== 'tank' || v.dead || (v.seats[1] || v.seats[0]) !== p.id || this.t < v.next) return;
    const l = Math.hypot(d[0], d[1], d[2]); if (!(l > .1)) return;
    const pitch = clamp(Math.asin(clamp(d[1] / l, -1, 1)), -.12, .5), yaw = Math.atan2(d[0], d[2]), dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    v.next = this.t + 3; v.ty = yaw; v.tp = pitch;
    const pr = { id: this.lootId++, type: 'shell', owner: p.id, w: 'tank', veh: v.id, x: v.x, y: v.y + 2.15, z: v.z, vx: dir[0] * 95, vy: dir[1] * 95, vz: dir[2] * 95, grav: 5, life: 6, splash: 8, dmg: 160 };
    this.projs.push(pr);
    this.emit({ t: 'shell', id: v.id, by: p.id, pr, o: [v.x + dir[0] * 3.8, v.y + 2.15 + dir[1] * 3.8, v.z + dir[2] * 3.8] });
  }
  enemy(a, b) { return a !== b && (!this.teams || a.team !== b.team); }

  fire(p, o, d) {
    const w = this.spec(p);
    if (!w || !p.alive || p.air || (p.veh !== null && !this.isPassenger(p)) || p.drink || p.frozen > this.t || this.t < p.switchAt - .08 || this.t < p.nextShot || p.reloadAt) return;
    if (this.mag(p) <= 0) return this.reload(p);
    const len = Math.hypot(d[0], d[1], d[2]); if (!(len > .1)) return;
    d = d.map(v => v / len);
    if (!o.every(Number.isFinite) || Math.hypot(o[0] - p.x, o[1] - p.y - 1.4, o[2] - p.z) > 4) o = [p.x, p.y + 1.45, p.z];
    /* never start a shot on the far side of a wall */
    { const ex = o[0] - p.x, ey = o[1] - p.y - 1.4, ez = o[2] - p.z, el = Math.hypot(ex, ey, ez); if (el > .05 && this.world.ray(p.x, p.y + 1.4, p.z, ex / el, ey / el, ez / el, el) < el) o = [p.x, p.y + 1.4, p.z]; }
    p.nextShot = Math.max(this.t - .05, p.nextShot) + 1 / w.rate;
    if (p.slot === 1) p.mags.perm--; else if (p.slot === 2) p.mags.grow--; else p.inv[p.slot - 3].mag--;
    const rar = this.rar(p), mul = p.slot > 2 ? S.rarMul(this.wkey(p), rar) : 1;
    const key = this.wkey(p), element = p.slot === 2 && p.lvl === 4 ? p.element : w.effect;
    const msg = { t: 'shot', id: p.id, r: rar, w: key, lvl: p.lvl, el: element || '', o, ends: [] };
    if (w.proj) {
      const pr = { id: this.lootId++, type: w.proj, owner: p.id, w: key, x: o[0], y: o[1], z: o[2], vx: d[0] * w.speed, vy: d[1] * w.speed + (w.proj === 'banana' ? 5 : 0), vz: d[2] * w.speed, grav: w.grav || 0, life: w.fuse || 6, splash: w.splash || 0, dmg: w.dmg * mul, r: rar };
      this.projs.push(pr); msg.pr = pr;
    } else for (let i = 0; i < w.pellets; i++) {
      const sp = w.spread * ((p.fl & 4) ? .35 : 1) * ((p.fl & 8) ? 1.5 : 1);
      const dx = d[0] + (Math.random() - .5) * 2 * sp, dy = d[1] + (Math.random() - .5) * 2 * sp, dz = d[2] + (Math.random() - .5) * 2 * sp, l = Math.hypot(dx, dy, dz);
      const r = [dx / l, dy / l, dz / l];
      const wall = this.world.ray(o[0], o[1], o[2], r[0], r[1], r[2], w.range);
      const hit = this.hitPlayers(p, o, r, wall);
      const vh = w.effect === 'portal' ? null : this.hitVehicle(p, o, r, hit ? hit.t : wall, hit ? hit.p.veh : null);
      const dist = vh ? vh.t : hit ? hit.t : wall;
      msg.ends.push([+(o[0] + r[0] * dist).toFixed(2), +(o[1] + r[1] * dist).toFixed(2), +(o[2] + r[2] * dist).toFixed(2), vh ? 0 : hit ? 1 : dist < w.range ? 0 : -1]);
      if (vh) { this.damageVehicle(vh.v, w.dmg * mul * VEHICLES[vh.v.type].armor, p); continue; }
      if (w.effect === 'portal') { if (dist < w.range) this.placePortal(p, o, r, dist); continue; }
      if (hit) {
        let dmg = w.dmg * mul * (hit.head ? 2 : 1); if (w.pellets > 1) dmg *= clamp(1.25 - dist / 45, .25, 1);
        const q = hit.p;
        if (element === 'freeze' || element === 'ice') { q.frozen = this.t + (element === 'ice' ? .6 : 2); q.drink = null; this.emit({ t: 'frozen', id: q.id, dur: q.frozen - this.t }); }
        if (element === 'fire') q.burn = { end: this.t + 3, by: p.id, next: this.t + .5 };
        if (element === 'magnet') { const dx2 = p.x - q.x, dz2 = p.z - q.z, l2 = Math.hypot(dx2, dz2) || 1, f = Math.min(30, l2 * 2.2); this.push(q, dx2 / l2 * f, 6, dz2 / l2 * f); }
        this.damage(q, dmg, p, key, hit.head);
        if (element === 'lightning') for (const c of this.players.values()) if (c !== q && c.alive && this.enemy(p, c) && !c.air && Math.hypot(c.x - q.x, c.y - q.y, c.z - q.z) < 7) { this.emit({ t: 'arc', a: [q.x, q.y + 1.2, q.z], b: [c.x, c.y + 1.2, c.z] }); this.damage(c, w.dmg * mul * .4, p, key, false); }
      }
    }
    this.emit(msg);
    if (this.mag(p) <= 0) this.reload(p);
  }
  push(q, x, y, z) { if (q.veh !== null) return; if (q.bot) { q.impulse = { x, z }; q.vy = y; q.ground = false; } else send(q.ws, { t: 'push', x, y, z }); }
  placePortal(p, o, r, dist) {
    const i = p.portalN++ % 2, d = dist - .8;
    let list = this.portals.get(p.id); if (!list) this.portals.set(p.id, list = [null, null]);
    const x = o[0] + r[0] * d, z = o[2] + r[2] * d;
    list[i] = { x, y: Math.max(this.world.height(x, z), o[1] + r[1] * d - 1.2), z };
    this.emit({ t: 'portal', id: p.id, i, x: list[i].x, y: list[i].y, z: list[i].z });
  }
  /* ray against head sphere and body cylinder, with a little lag compensation */
  hitPlayers(from, o, d, max) {
    let best = null;
    const back = from.bot ? 0 : 3;
    for (const q of this.players.values()) {
      if (!q.alive || q.air === 'plane' || !this.enemy(from, q) || (q.veh !== null && VEHICLES[this.vehicles[q.veh].type].closed)) continue;
      const h = q.hist.length > back ? q.hist[q.hist.length - 1 - back] : q;
      for (const at of back ? [h, q] : [q]) {
        const crouch = q.fl & 1 ? .45 : 0;
        const hx = at.x - o[0], hy = at.y + 1.66 - crouch - o[1], hz = at.z - o[2];
        let t = hx * d[0] + hy * d[1] + hz * d[2];
        if (t > 0 && t < max && Math.hypot(hx - d[0] * t, hy - d[1] * t, hz - d[2] * t) < .23) { if (!best || t < best.t) best = { p: q, t, head: true }; continue; }
        const a = d[0] * d[0] + d[2] * d[2]; if (a < 1e-6) continue;
        const bx = o[0] - at.x, bz = o[2] - at.z, b = bx * d[0] + bz * d[2], c = bx * bx + bz * bz - .42 * .42, disc = b * b - a * c;
        if (disc < 0) continue;
        t = (-b - Math.sqrt(disc)) / a; const y = o[1] + d[1] * t - at.y;
        if (t > 0 && t < max && y > 0 && y < 1.55 - crouch) if (!best || t < best.t) best = { p: q, t, head: false };
      }
    }
    return best;
  }
  damage(q, amt, by, wkey, head, noShield) {
    if (!q.alive || this.over) return;
    amt = Math.max(1, Math.round(amt));
    let left = amt;
    if (!noShield && q.sh > 0) { const a = Math.min(q.sh, left); q.sh -= a; left -= a; }
    q.hp -= left;
    if (by && by !== q) { q.lastHurt = { id: by.id, at: this.t, w: wkey }; send(by.ws, { t: 'hit', id: q.id, dmg: amt, head, hp: Math.max(0, q.hp), sh: q.sh }); if (q.bot && !q.bot.target) { q.bot.target = by.id; q.bot.seen = this.t + DIFF[this.set.diff].react * .5; } }
    send(q.ws, { t: 'hurt', dmg: amt, from: by ? [by.x, by.z] : null, hp: Math.max(0, q.hp), sh: q.sh });
    if (q.hp <= 0) this.kill(q, by && by !== q ? by : q.lastHurt && this.t - q.lastHurt.at < 8 ? this.players.get(q.lastHurt.id) : null, wkey || 'zone', head);
  }
  kill(q, by, wkey, head) {
    if (!q.alive) return;
    q.alive = false; q.hp = 0; q.drink = null; this.deaths.push(q.id);
    if (q.veh !== null) this.unseat(q);
    const y = Math.max(this.world.height(q.x, q.z), q.air ? 0 : q.y) + .15; let a = 0;
    for (const it of q.inv) if (it) this.addLoot({ k: 'w', key: it.key, r: it.r, mag: it.mag, res: it.res, x: q.x + Math.cos(a += 1.3), y, z: q.z + Math.sin(a) });
    for (const k of q.p5.concat(q.p6)) this.addLoot({ k: 'p', key: k, x: q.x + Math.cos(a += 1.3) * 1.3, y, z: q.z + Math.sin(a) * 1.3 });
    q.inv = [null, null]; q.p5 = []; q.p6 = [];
    if (by && by.alive !== undefined && by !== q) {
      by.kills++;
      if (by.lvl < 5) { by.lvl++; by.mags.grow = GROW[by.lvl].mag; if (by.slot === 2) by.reloadAt = 0; this.emit({ t: 'evolve', id: by.id, lvl: by.lvl, element: by.element }); }
      this.sendInv(by);
    }
    const alive = [...this.players.values()].filter(p => p.alive).length;
    this.emit({ t: 'kill', by: by ? by.id : null, id: q.id, w: wkey, head: !!head, alive, kills: by ? by.kills : 0 });
    const place = alive + 1;
    send(q.ws, { t: 'died', place, kills: q.kills, by: by ? by.id : null, reward: this.teams ? null : place <= 3 ? [1500, 1000, 500][place - 1] : 50 + 20 * q.kills, fallback: 50 + 20 * q.kills });
    this.checkEnd();
  }
  checkEnd() {
    if (this.over) return;
    const alive = [...this.players.values()].filter(p => p.alive);
    const done = this.teams ? new Set(alive.map(p => p.team)).size <= 1 : alive.length <= 1;
    if (!done) return;
    this.over = true;
    const winTeam = this.teams && alive.length ? alive[0].team : null;
    const order = p => p.alive ? 1e6 : this.deaths.indexOf(p.id);
    const list = [...this.players.values()].sort(this.teams ? (a, b) => b.kills - a.kills || order(b) - order(a) : (a, b) => order(b) - order(a));
    const results = list.map((p, i) => ({ id: p.id, name: p.name, char: p.char, team: p.team, kills: p.kills, place: i + 1, reward: i < 3 ? [1500, 1000, 500][i] : 50 + 20 * p.kills, win: this.teams ? p.team === winTeam : i === 0 }));
    setTimeout(() => { this.stop(); if (this.room.game === this) { this.room.game = null; cast(this.room, { t: 'end', results, winTeam, mode: this.set.mode }); lobbyState(this.room); } }, 2500);
  }
  explode(x, y, z, pr) {
    const owner = this.players.get(pr.owner);
    this.emit({ t: 'boom', id: pr.id, type: pr.type, x, y, z, r: pr.splash });
    if (!owner) return;
    for (const v of this.vehicles) {
      if (v.dead || v.id === pr.veh || this.friendlyVehicle(owner, v)) continue;
      const d = Math.max(0, Math.hypot(v.x - x, v.y + 1 - y, v.z - z) - VEHICLES[v.type].hw);
      if (d < pr.splash) this.damageVehicle(v, pr.dmg * 2 * clamp(1.2 - d / pr.splash, .25, 1), owner);
    }
    for (const q of this.players.values()) {
      if (!q.alive || q.air === 'plane' || (q !== owner && !this.enemy(owner, q)) || (q.veh !== null && VEHICLES[this.vehicles[q.veh].type].closed)) continue;
      const dx = q.x - x, dy = q.y + 1 - y, dz = q.z - z, d = Math.hypot(dx, dy, dz);
      if (d > pr.splash) continue;
      if (d > 1 && this.world.ray(x, y + .3, z, dx / d, (dy - .3) / d, dz / d, d) < d - .8) continue;
      this.push(q, dx / (d || 1) * 9, 5, dz / (d || 1) * 9);
      this.damage(q, pr.dmg * clamp(1.2 - d / pr.splash, .25, 1) * (q === owner ? .4 : 1), owner, pr.w, false);
    }
  }
  tickProjectiles(dt) {
    this.projs = this.projs.filter(pr => {
      pr.life -= dt; pr.vy -= pr.grav * dt;
      let dx = pr.vx * dt, dy = pr.vy * dt, dz = pr.vz * dt; const len = Math.hypot(dx, dy, dz) || 1e-6;
      const owner = this.players.get(pr.owner);
      const wall = this.world.ray(pr.x, pr.y, pr.z, dx / len, dy / len, dz / len, len);
      const hit = owner && pr.type !== 'banana' ? this.hitPlayers(owner, [pr.x, pr.y, pr.z], [dx / len, dy / len, dz / len], wall) : null;
      const vh = owner && pr.type !== 'banana' ? this.hitVehicle(owner, [pr.x, pr.y, pr.z], [dx / len, dy / len, dz / len], hit ? hit.t : wall, hit ? hit.p.veh : null, pr.veh) : null;
      if (vh) {
        const x = pr.x + dx / len * vh.t, y = pr.y + dy / len * vh.t, z = pr.z + dz / len * vh.t;
        if (pr.splash) this.explode(x, y, z, pr); else { this.damageVehicle(vh.v, pr.dmg * VEHICLES[vh.v.type].armor, owner); this.emit({ t: 'boom', id: pr.id, type: pr.type, x, y, z, r: 0 }); }
        return false;
      }
      if (hit) {
        const x = pr.x + dx / len * hit.t, y = pr.y + dy / len * hit.t, z = pr.z + dz / len * hit.t;
        if (pr.splash) this.explode(x, y, z, pr); else { this.damage(hit.p, pr.dmg * (hit.head ? 2 : 1), owner, pr.w, hit.head); this.emit({ t: 'boom', id: pr.id, type: pr.type, x, y, z, r: 0 }); }
        return false;
      }
      if (wall < len) {
        const x = pr.x + dx / len * Math.max(0, wall - .1), y = pr.y + dy / len * Math.max(0, wall - .1), z = pr.z + dz / len * Math.max(0, wall - .1);
        if (pr.type === 'banana') { pr.x = x; pr.y = y; pr.z = z; pr.vy = Math.abs(pr.vy) * .4; pr.vx *= .55; pr.vz *= .55; }
        else { if (pr.splash) this.explode(x, y, z, pr); else this.emit({ t: 'boom', id: pr.id, type: pr.type, x, y, z, r: 0 }); return false; }
      } else { pr.x += dx; pr.y += dy; pr.z += dz; }
      if (pr.life <= 0) { if (pr.splash) this.explode(pr.x, pr.y, pr.z, pr); else this.emit({ t: 'boom', id: pr.id, type: pr.type, x: pr.x, y: pr.y, z: pr.z, r: 0 }); return false; }
      return true;
    });
  }
  nextZone() {
    const z = this.zone, st = ZONE[z.stage]; if (!st) return;
    const cur = Math.min(z.r, 720), a = Math.random() * 6.28, d = Math.random() * Math.max(0, cur - st[2]) * .7;
    z.to = { x: clamp(z.x + Math.cos(a) * d, -450, 450), z: clamp(z.z + Math.sin(a) * d, -450, 450), r: st[2] };
  }
  zoneMsg() { const z = this.zone; return { x: z.x, z: z.z, r: z.r, to: z.to, phase: z.phase, time: z.time }; }
  tickZone(dt) {
    const z = this.zone, st = ZONE[z.stage]; if (!st) return;
    z.time -= dt;
    if (z.phase === 'wait') { if (z.time <= 0) { z.phase = 'shrink'; z.time = st[1] / FAST; z.from = { x: z.x, z: z.z, r: z.r }; z.dps = st[3]; } }
    else {
      const k = clamp(1 - z.time / (st[1] / FAST), 0, 1);
      z.x = S.lerp(z.from.x, z.to.x, k); z.z = S.lerp(z.from.z, z.to.z, k); z.r = S.lerp(z.from.r, z.to.r, k);
      if (z.time <= 0) { z.stage++; z.phase = 'wait'; z.time = ZONE[z.stage] ? ZONE[z.stage][0] / FAST : 9999; if (ZONE[z.stage]) this.nextZone(); }
    }
  }
  tick(dt) {
    this.t += dt;
    if (this.over) return;
    this.tickZone(dt);
    if (this.drops.length && this.t > this.drops[0]) {
      this.drops.shift();
      const zz = this.zone.to || this.zone, a = Math.random() * 6.28, r = Math.random() * Math.min(zz.r, 300) * .6;
      const x = clamp(zz.x + Math.cos(a) * r, -600, 600), z = clamp(zz.z + Math.sin(a) * r, -600, 600), ground = Math.max(.2, this.world.height(x, z));
      const c = { id: this.crates.length, x, z, y: ground + 150, ground, open: false }; this.crates.push(c); this.emit({ t: 'airdrop', c });
    }
    for (const c of this.crates) if (c.y > c.ground) c.y = Math.max(c.ground, c.y - 11 * dt);
    const second = Math.floor(this.t) !== Math.floor(this.t - dt);
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (p.bot) this.botTick(p, dt);
      else if (p.air) { /* never let an idle player hang in the air */
        if (p.air === 'plane' && this.t > this.plane.dur) { p.air = 'fall'; p.x = this.plane.x1 * .6; p.z = this.plane.z1 * .6; }
        if (this.t > this.plane.dur + 30) { p.air = ''; p.y = Math.max(0, this.world.height(p.x, p.z)); send(p.ws, { t: 'tp', x: p.x, y: p.y, z: p.z, land: 1 }); }
      }
      p.hist.push({ x: p.x, y: p.y, z: p.z }); if (p.hist.length > 8) p.hist.shift();
      if (p.drink && this.t >= p.drink.end) this.finishDrink(p);
      if (p.reloadAt && this.t >= p.reloadAt) this.finishReload(p);
      if (p.burn && this.t > p.burn.next) { p.burn.next += .5; this.damage(p, 4, this.players.get(p.burn.by), 'fire'); if (p.burn && this.t > p.burn.end) p.burn = null; }
      if (second && !p.air && this.zone.dps && Math.hypot(p.x - this.zone.x, p.z - this.zone.z) > this.zone.r) this.damage(p, this.zone.dps, null, 'zone', false, true);
      if (!p.alive) continue;
      /* portals */
      if (this.t > p.tpAt && p.veh === null) for (const list of this.portals.values()) {
        if (!list[0] || !list[1]) continue;
        for (let i = 0; i < 2; i++) if (this.t > p.tpAt && Math.hypot(p.x - list[i].x, p.z - list[i].z) < 1.1 && Math.abs(p.y - list[i].y) < 1.6) { const o = list[1 - i]; p.tpAt = this.t + 1.5; p.x = o.x; p.y = o.y + .1; p.z = o.z; send(p.ws, { t: 'tp', x: o.x, y: o.y + .1, z: o.z }); this.emit({ t: 'warp', x: o.x, y: o.y, z: o.z }); }
      }
    }
    this.respawnVehicles();
    /* riders follow their seat, the turret follows the gunner */
    for (const v of this.vehicles) {
      v.seats.forEach((id, i) => { if (!id) return; const q = this.players.get(id), s = S.seatPos(v, i); q.x = s.x; q.y = v.y; q.z = s.z; q.vy = 0; });
      const gunner = this.players.get(v.seats[1] || v.seats[0]);
      if (gunner && VEHICLES[v.type].cat === 'tank') { v.ty = gunner.yaw; v.tp = gunner.pitch; }
    }
    /* vehicles hit people */
    for (const v of this.vehicles) if (v.seats[0] && Math.abs(v.speed) > 7) {
      const drv = this.players.get(v.seats[0]), reach = VEHICLES[v.type].hl * .9;
      for (const q of this.players.values()) if (q.alive && !q.air && q.veh === null && this.enemy(drv, q) && Math.hypot(q.x - v.x, q.z - v.z) < reach && Math.abs(q.y - v.y) < 2 && !(q.ranAt > this.t)) { q.ranAt = this.t + 1; this.damage(q, Math.abs(v.speed) * 3, drv, 'vehicle'); this.push(q, -Math.sin(v.yaw) * 12, 7, -Math.cos(v.yaw) * 12); }
    }
    this.tickProjectiles(dt);
    const ps = [];
    for (const p of this.players.values()) ps.push([p.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(2), +p.pitch.toFixed(2), p.fl | (p.drink ? 16 : 0) | (p.frozen > this.t ? 32 : 0), this.wkey(p), p.lvl, Math.ceil(p.hp), p.sh, p.air, p.veh === null ? -1 : p.veh, p.alive ? 1 : 0, p.kills, this.rar(p)]);
    this.emit({ t: 's', time: +this.t.toFixed(2), p: ps, z: this.zoneMsg(), v: this.vehicles.map(v => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2), +v.yaw.toFixed(2), v.hp, +v.ty.toFixed(2), +v.tp.toFixed(2), v.dead ? 1 : 0, v.seats]) });
  }

  /* ---------------- bots ---------------- */
  los(a, b) {
    const dx = b.x - a.x, dy = b.y + 1.4 - a.y - 1.55, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1;
    return this.world.ray(a.x, a.y + 1.55, a.z, dx / d, dy / d, dz / d, d) >= d - .3;
  }
  botTick(p, dt) {
    const b = p.bot, D = DIFF[this.set.diff], W = this.world;
    if (p.air === 'plane') {
      const k = clamp(this.t / this.plane.dur, 0, 1); p.x = S.lerp(this.plane.x0, this.plane.x1, k); p.z = S.lerp(this.plane.z0, this.plane.z1, k); p.y = this.plane.y;
      const dist = Math.hypot(b.drop.x - p.x, b.drop.z - p.z);
      if (k > .98 || (dist < 210 && this.t * FAST > 2 && Math.random() < .08) || this.t * FAST > b.jumpAt + 6) p.air = 'fall';
      return;
    }
    if (p.air) {
      const dx = b.drop.x - p.x, dz = b.drop.z - p.z, d = Math.hypot(dx, dz) || 1, sp = Math.min(p.air === 'fall' ? 34 : 14, d), ground = W.height(p.x, p.z);
      p.x += dx / d * sp * dt; p.z += dz / d * sp * dt; p.yaw = Math.atan2(dx, dz);
      if (p.air === 'fall' && p.y - ground < 75) p.air = 'chute';
      p.vy = -(p.air === 'fall' ? 45 : 11) * FAST;
      W.move(p, 0, 0, dt, 1.8, 0);
      if (p.ground || p.y <= .5) { p.air = ''; p.vy = 0; }
      return;
    }
    if (p.frozen > this.t) { p.fl = 0; W.move(p, 0, 0, dt); return; }
    b.think -= dt;
    let tgt = b.target && this.players.get(b.target);
    if (tgt && (!tgt.alive || tgt.air === 'plane')) { tgt = null; b.target = null; }
    if (b.think <= 0) {
      b.think = .25 + Math.random() * .1;
      /* acquire: nearest visible enemy inside view range and field of view */
      let best = null, bd = D.view;
      for (const q of this.players.values()) {
        if (!q.alive || q.air || !this.enemy(p, q)) continue;
        const d = Math.hypot(q.x - p.x, q.z - p.z); if (d >= bd) continue;
        let rel = Math.atan2(q.x - p.x, q.z - p.z) - p.yaw; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        if (Math.abs(rel) > 1.7 && d > 18 && b.target !== q.id) continue;
        if (this.los(p, q)) { best = q; bd = d; }
      }
      if (best) { if (b.target !== best.id) { b.target = best.id; b.seen = this.t; } tgt = best; b.visible = true; b.memory = { x: best.x, z: best.z, at: this.t }; }
      else { b.visible = false; if (tgt && (!b.memory || this.t - b.memory.at > 6)) { b.target = null; tgt = null; } }
      /* teammates share what they see so they push together */
      if (this.teams && !b.visible) for (const q of this.players.values()) if (q !== p && q.alive && q.bot && q.team === p.team && q.bot.visible && q.bot.target && Math.hypot(q.x - p.x, q.z - p.z) < 120) { b.memory = Object.assign({}, q.bot.memory); break; }
      /* pick a destination */
      const z = this.zone, zt = z.to || z, outside = Math.hypot(p.x - zt.x, p.z - zt.z) > zt.r * .85 && (z.phase === 'shrink' || z.time < 25 || Math.hypot(p.x - z.x, p.z - z.z) > z.r);
      const weak = p.hp < 45, hasHeal = p.p5.length && p.hp < 70, hasSh = p.p6.length && p.sh < 40;
      b.lootGoal = null;
      if (tgt && (weak || p.reloadAt) && b.visible) b.goal = this.findCover(p, tgt) || b.goal;
      else if (outside) b.goal = { x: zt.x + (Math.random() - .5) * zt.r * .5, z: zt.z + (Math.random() - .5) * zt.r * .5 };
      else {
        let item = null, id = 70;
        for (const it of this.loot.values()) {
          if (b.skip.has(it.id) || Math.abs(it.y - p.y) > 2.5) continue;
          const want = it.k === 'w' ? p.inv.indexOf(null) >= 0 && !p.inv.some(o => o && o.key === it.key && o.r >= it.r) && it.key !== 'portal' : (POTS[it.key].slot === 5 ? p.p5 : p.p6).length < 2;
          if (!want) continue;
          const d = Math.hypot(it.x - p.x, it.z - p.z); if (d < id) { id = d; item = it; }
        }
        if (item && (!tgt || id < 8)) { b.goal = { x: item.x, z: item.z }; b.lootGoal = item.id; }
        else if (tgt) b.goal = { x: tgt.x, z: tgt.z };
        else if (b.memory && this.t - b.memory.at < 8) b.goal = { x: b.memory.x, z: b.memory.z };
        else if (!b.goal || Math.hypot(b.goal.x - p.x, b.goal.z - p.z) < 4) {
          const mate = this.teams && [...this.players.values()].find(q => q !== p && q.alive && q.team === p.team && !q.air);
          const c = mate && Math.random() < .6 ? mate : zt;
          const spread = c === mate ? 12 : Math.min(zt.r, 160);
          b.goal = { x: c.x + (Math.random() - .5) * spread, z: c.z + (Math.random() - .5) * spread };
        }
      }
      if ((hasHeal || hasSh) && (!b.visible || Math.hypot(tgt.x - p.x, tgt.z - p.z) > 45)) this.usePot(p, hasHeal ? 5 : 6);
      if (b.lootGoal) { const it = this.loot.get(b.lootGoal); if (it && Math.hypot(it.x - p.x, it.z - p.z) < 2) this.take(p, it); }
      if (Math.random() < .12) b.side = -b.side;
    }
    /* weapon choice */
    let dist = tgt ? Math.hypot(tgt.x - p.x, tgt.z - p.z) : 99;
    if (tgt && !p.drink) {
      let want = 1, score = -1;
      for (let s = 1; s <= 4; s++) {
        const w = this.spec(p, s); if (!w || !w.dmg) continue;
        if (s > 2 && p.inv[s - 3].mag + p.inv[s - 3].res <= 0) continue;
        let v = w.dmg * (s > 2 ? S.rarMul(p.inv[s - 3].key, p.inv[s - 3].r) : 1) * w.pellets * Math.min(w.rate, 10) * (dist > w.range * .7 ? .1 : 1) * (w.pellets > 1 && dist > 18 ? .3 : 1) * (w.splash && dist < 9 ? .05 : 1) * (w.zoom > 4 && dist < 30 ? .4 : 1);
        if (v > score) { score = v; want = s; }
      }
      if (want !== p.slot && this.t > p.switchAt + 1.5) this.setSlot(p, want);
    }
    /* movement with simple obstacle avoidance */
    let mx = 0, mz = 0;
    const goal = b.goal && this.viaDoor(p, b.goal);
    if (goal) { const dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz); if (d > 1.2) { mx = dx / d; mz = dz / d; } }
    if (tgt && b.visible && !b.lootGoal && p.hp >= 45 && !p.reloadAt && dist < 40) {
      const dx = (tgt.x - p.x) / (dist || 1), dz = (tgt.z - p.z) / (dist || 1), fwd = dist > 22 ? .5 : dist < 8 ? -.6 : 0;
      mx = dx * fwd - dz * b.side * .8; mz = dz * fwd + dx * b.side * .8;
    }
    if (mx || mz) {
      const base = Math.atan2(mx, mz);
      for (const off of [0, .6 * b.side, -.6 * b.side, 1.3 * b.side, -1.3 * b.side, 2.3 * b.side]) {
        const a = base + off;
        if (W.ray(p.x, p.y + .7, p.z, Math.sin(a), 0, Math.cos(a), 1.6) >= 1.6 && W.height(p.x + Math.sin(a) * 3, p.z + Math.cos(a) * 3) > -1) { mx = Math.sin(a); mz = Math.cos(a); break; }
      }
    }
    const sp = (p.drink ? 2 : p.reloadAt ? 4 : p.speedT > this.t ? 8.5 : tgt && b.visible ? 4.2 : 6);
    const px = p.x, pz = p.z;
    if (p.impulse) { W.move(p, p.impulse.x * dt, p.impulse.z * dt, dt); p.impulse.x *= .9; p.impulse.z *= .9; if (Math.hypot(p.impulse.x, p.impulse.z) < 1) p.impulse = null; }
    else W.move(p, mx * sp * dt, mz * sp * dt, dt);
    if ((mx || mz) && Math.hypot(p.x - px, p.z - pz) < sp * dt * .3) { b.stuck += dt; if (b.stuck > .4 && p.ground) p.vy = 7.5; if (b.stuck > 1.6) { b.stuck = 0; b.side = -b.side; if (b.lootGoal) b.skip.add(b.lootGoal); b.goal = { x: p.x + (Math.random() - .5) * 30, z: p.z + (Math.random() - .5) * 30 }; b.think = 1.2; } }
    else b.stuck = Math.max(0, b.stuck - dt * .5);
    p.fl = (mx || mz ? 8 : 0) | (sp > 5 && (mx || mz) ? 2 : 0) | (p.hp < 45 && !b.visible && !mx && !mz ? 1 : 0);
    /* aim and shoot */
    if (tgt && b.visible) {
      const dx = tgt.x - p.x, dz = tgt.z - p.z, dy = tgt.y + 1.15 - p.y - 1.45;
      p.yaw = Math.atan2(dx, dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz)); p.fl |= 4;
      const w = this.spec(p);
      if (w && this.t - b.seen > D.react && dist < Math.min(w.range, D.view) && !(w.splash && dist < 7) && Math.sin(this.t * 2.3 + p.x) < D.burst * 2 - 1) {
        const e = D.err * (1 + dist / 120), o = [p.x + Math.sin(p.yaw) * .6, p.y + 1.45, p.z + Math.cos(p.yaw) * .6];
        let vy = dy; if (w.grav) vy += .5 * w.grav * Math.pow(dist / w.speed, 2);
        const l = Math.hypot(dx, vy, dz);
        this.fire(p, o, [dx / l + (Math.random() - .5) * 2 * e, vy / l + (Math.random() - .5) * 2 * e, dz / l + (Math.random() - .5) * 2 * e]);
      }
    } else { if (mx || mz) p.yaw = Math.atan2(mx, mz); p.pitch = 0; const w = this.spec(p); if (w && this.mag(p) < w.mag * .5) this.reload(p); }
  }
  /* buildings have doors in the middle of both side walls: go through them, not into walls */
  viaDoor(p, goal) {
    const inside = (b, q) => q.x > b.x0 && q.x < b.x1 && q.z > b.z0 && q.z < b.z1;
    const from = this.world.buildings.find(b => inside(b, p)), to = this.world.buildings.find(b => inside(b, goal));
    const B = from || to; if (!B || from === to) return goal;
    const other = from ? goal : p, cz = (B.z0 + B.z1) / 2, left = other.x < (B.x0 + B.x1) / 2;
    const out = { x: left ? B.x0 - 1.4 : B.x1 + 1.4, z: cz }, inn = { x: left ? B.x0 + 1.4 : B.x1 - 1.4, z: cz };
    const atDoor = Math.abs(p.z - cz) < .7 && Math.abs(p.x - (left ? B.x0 : B.x1)) < 1.9;
    if (from) return atDoor ? out : inn;
    if (atDoor) return inn;
    /* walk around the building if it stands between the bot and its door */
    if ((left ? p.x > B.x0 : p.x < B.x1)) return { x: out.x, z: p.z < cz ? B.z0 - 1.6 : B.z1 + 1.6 };
    return out;
  }
  findCover(p, from) {
    const list = this.world.near(p.x, p.z, 14, []);
    let best = null, bd = 1e9;
    for (const b of list) {
      if (b[4] < p.y + 1.1 || b[1] > p.y + 1 || b[3] - b[0] > 9 || b[5] - b[2] > 9) continue;
      const cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, dx = cx - from.x, dz = cz - from.z, l = Math.hypot(dx, dz) || 1;
      const x = cx + dx / l * (Math.max(b[3] - b[0], b[5] - b[2]) / 2 + .8), z = cz + dz / l * (Math.max(b[3] - b[0], b[5] - b[2]) / 2 + .8);
      const d = Math.hypot(x - p.x, z - p.z); if (d < bd) { bd = d; best = { x, z }; }
    }
    return best;
  }
  /* ---------------- human input ---------------- */
  input(p, m) {
    if (!p.alive) return;
    if (m.t === 'st') {
      const [x, y, z, yaw, pitch] = m.p.map(Number);
      if ([x, y, z, yaw, pitch].every(Number.isFinite)) { if (p.veh === null) { p.x = clamp(x, -800, 800); p.y = clamp(y, -10, 260); p.z = clamp(z, -800, 800); } p.yaw = yaw; p.pitch = clamp(pitch, -1.5, 1.5); }
      p.fl = m.fl & 79;
      if (p.air && p.air !== 'plane') p.air = m.air === 'chute' ? 'chute' : m.air === 'fall' ? 'fall' : '';
      if (p.veh !== null && p.seat === 0 && m.v) { const v = this.vehicles[p.veh]; v.x = num(m.v[0], -800, 800, v.x); v.y = num(m.v[1], -10, 200, v.y); v.z = num(m.v[2], -800, 800, v.z); v.yaw = num(m.v[3], -1e6, 1e6, v.yaw); v.speed = num(m.v[4], -40, 40, 0); }
    }
    else if (m.t === 'jump' && p.air === 'plane' && this.t > 1) p.air = 'fall';
    else if (m.t === 'slot') this.setSlot(p, m.s | 0);
    else if (m.t === 'fire' && Array.isArray(m.o) && Array.isArray(m.d)) this.fire(p, m.o.map(Number), m.d.map(Number));
    else if (m.t === 'reload') this.reload(p);
    else if (m.t === 'loot') this.interact(p);
    else if (m.t === 'use') this.usePot(p, m.s === 6 ? 6 : 5);
    else if (m.t === 'veh') this.vehicleToggle(p);
    else if (m.t === 'shell' && Array.isArray(m.d)) this.shell(p, m.d.map(Number));
  }
}

/* ================= SOCKET ================= */
const wss = new WebSocketServer({ server, maxPayload: 8192 });
wss.on('connection', ws => {
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => leave(ws));
  ws.on('error', () => {});
});
function handle(ws, m) {
  const me = ws.member, room = me && me.room;
  if (m.t === 'create' || m.t === 'join') {
    leave(ws);
    const name = cleanName(m.name); if (!name) return send(ws, { t: 'error', code: 'noName' });
    const member = { id: 'p' + (nextId++), ws, name, char: num(m.char, 0, CHARS.length - 1, 0) | 0, stats: m.stats || {}, team: 0 };
    let r;
    if (m.t === 'create') {
      const s = m.set || {};
      let code = String(s.code || '');
      if (!/^\d{6}$/.test(code) || rooms.has(code)) { do code = String(Math.random() * 1e6 | 0).padStart(6, '0'); while (rooms.has(code)); }
      r = { code, members: [], host: member.id, game: null, set: { mode: ['br', 'pvp', 'coop'].includes(s.mode) ? s.mode : 'br', max: num(s.max, 2, 30, 10) | 0, bots: !!s.bots, botCount: num(s.botCount, 1, 29, 6) | 0, diff: DIFF[s.diff] ? s.diff : 'normal' } };
      rooms.set(code, r);
    } else {
      r = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!r) return send(ws, { t: 'error', code: 'noRoom' });
      if (r.game) return send(ws, { t: 'error', code: 'running' });
      if (r.members.length >= r.set.max) return send(ws, { t: 'error', code: 'full' });
    }
    member.room = r; ws.member = member; assignTeam(r, member); r.members.push(member);
    send(ws, { t: 'joined', you: member.id });
    lobbyState(r);
    return;
  }
  if (!room) return;
  if (m.t === 'leave') { leave(ws); return; }
  if (m.t === 'me' && !room.game) { me.char = num(m.char, 0, CHARS.length - 1, 0) | 0; me.stats = m.stats || me.stats; return lobbyState(room); }
  if (m.t === 'start') {
    if (room.host !== me.id || room.game) return;
    let count = room.members.length;
    if (room.set.mode === 'coop') count += room.set.botCount; else if (room.set.bots) count = room.set.max;
    if (count < 2) return send(ws, { t: 'error', code: 'need2' });
    if (room.set.mode === 'pvp' && !room.set.bots && room.members.length < 2) return send(ws, { t: 'error', code: 'need2' });
    room.game = new Game(room);
    return;
  }
  const g = room.game; if (!g) return;
  const p = g.players.get(me.id); if (p) g.input(p, m);
}
server.listen(PORT, () => console.log('Island Royale running on http://localhost:' + PORT));
