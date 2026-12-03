(function forgeProfileEditorV421() {
    const { calculateStats } = load('utils/statEngine.js');
    const { clanNodeCaps, clanNodeValueAtLevel, clanNodeMaxLevel, isInfiniteClanNode } = load('utils/clanTechStacking.js');
    const { SEASON_STATS, fairySummary } = load('utils/fairies.js');
    const {
      SLOT_TO_SKIN_TYPE, skinMaxLevel, skinStatIncreasePerLevel,
      resolvedSkinStats, activeSetTiers, setPieceCount, setDisplayName,
      skinDisplayName, withArchivedSkins
    } = load('utils/skinArchive.js');

    const esc = s => String(s || '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
    const fmt = (n, d = 1) => Number(n || 0).toLocaleString('ru-RU', { maximumFractionDigits: d });
    const fmtPct1 = n => Number(n || 0).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
    const fmtInt = n => Math.round(Number(n || 0)).toLocaleString('ru-RU');

    const THEME_KEY = 'fm-forge-check-theme';
    const AUTOPUSH_KEY = 'fm-forge-check-gist-autopush';
    const GIST_KEY = 'fm-forge-check-gist';

    const TREE_LABELS = {
      Forge: 'Кузня',
      Power: 'Сила',
      SkillsPetTech: 'Навыки и петы'
    };

    const SLOTS = {
      Weapon: 'Оружие', Helmet: 'Шлем', Body: 'Броня', Gloves: 'Перчатки',
      Belt: 'Пояс', Necklace: 'Ожерелье', Ring: 'Кольцо', Shoe: 'Обувь'
    };
    const SLOT_TO_JSON = { Body: 'Armour', Shoe: 'Shoes' };

    const AGE_NAMES = {
      0: 'Первобытная', 1: 'Средневековье', 2: 'Раннее Новое', 3: 'Новое время',
      4: 'Космос', 5: 'Межзвёздная', 6: 'Мультивселенная', 7: 'Квантовая',
      8: 'Подземный мир', 9: 'Божественная', 10: 'Эпоха 11', 11: 'Эпоха 12', 12: 'Эпоха 13'
    };

    const WEAPONS_RU = {
      4: ['Бластер', 'Робо-меч', 'Сабля', 'Космическое оружие', 'Космический пистолет'],
      5: ['Двойная сабля', 'Ионный бластер', 'Изобарический резак', 'Свет и щит', 'Плазменная винтовка', 'Лучевое оружие'],
      6: ['Проецируемая сабля', 'Копьё', 'Трезубец', 'Виртуальный лук', 'Виртуальный пистолет', 'Виртуальный меч']
    };

    const STAT_NAMES = {
      MeleeDamageMulti: 'Урон ближнего боя', DamageMulti: 'Урон', LifeSteal: 'Вампиризм',
      AttackSpeed: 'Скорость атаки', DoubleDamageChance: 'Двойной шанс', HealthMulti: 'Здоровье',
      HealthRegen: 'Регенерация здоровья', BlockChance: 'Шанс блока', CriticalChance: 'Шанс крита',
      CriticalMulti: 'Критический урон', RangedDamageMulti: 'Урон дальнего боя',
      SkillDamageMulti: 'Урон навыков', SkillHealthMulti: 'Лечение навыков',
      SkillCooldownMulti: 'Сокращение перезарядки', MoveSpeed: 'Скорость движения',
      AttackRange: 'Дальность атаки', ReflectChance: 'Шанс отражения',
      CriticalDamageReduction: 'Снижение крит. урона', NthAttackDamageMulti: 'Урон каждой 5-й атаки'
    };

    const NODE_RU = {
      WeaponBonus: 'Оружие', HelmetBonus: 'Шлем', BodyBonus: 'Броня',
      GloveBonus: 'Перчатки', BeltBonus: 'Пояс', NecklaceBonus: 'Ожерелье',
      RingBonus: 'Кольцо', ShoeBonus: 'Обувь',
      PetBonusDamage: 'Урон петов', PetBonusHealth: 'HP петов',
      MountDamage: 'Урон маунта', MountHealth: 'HP маунта',
      SkillPassiveDamage: 'Пасс. урон нав.', SkillPassiveHealth: 'Пасс. HP нав.',
      SkillDamage: 'Урон навыков',
      PlayerMoveSpeed: 'Скорость бега', PlayerAttackRange: 'Дальность',
      MissionDamage: 'Миссии урон', MissionHealth: 'Миссии HP',
      ClanWarDamage: 'КВ урон', ClanWarHealth: 'КВ HP',
      HammerThiefDungeonDamage: 'Молоты урон', HammerThiefDungeonHealth: 'Молоты HP',
      GhostTownDungeonDamage: 'Навыки урон', GhostTownDungeonHealth: 'Навыки HP',
      InvasionDungeonDamage: 'Яйца урон', InvasionDungeonHealth: 'Яйца HP',
      ZombieRushDungeonDamage: 'Зомби урон', ZombieRushDungeonHealth: 'Зомби HP',
      CriticalChance: 'Шанс крита', CriticalDamage: 'Крит урон',
      AttackSpeed: 'Скор. атаки', DoubleDamageChance: 'Двойной удар',
      BlockChance: 'Шанс блока', LifeSteal: 'Вампиризм', HealthRegen: 'Реген HP',
      Damage: 'Урон', Health: 'Здоровье', TimerSpeed: 'КД навыков',
      Experience: 'Опыт', SellPrice: 'Цена продажи', FreebieChance: 'Шанс бонуса'
    };

    const SKILL_NAMES = {
      Meat: 'Мясо (Хил)', Morale: 'Мораль (Бафф)', Arrows: 'Стрелы', Shuriken: 'Сюрикены',
      Shout: 'Крик', Meteorite: 'Метеорит', Berserk: 'Берсерк (Бафф)', Stampede: 'Табун',
      Thorns: 'Шипы', Bomb: 'Бомба', Worm: 'Червь', Lightning: 'Молния',
      Buff: 'Бафф', HigherMorale: 'Высшая мораль', RainOfArrows: 'Дождь стрел',
      StrafeRun: 'Авиаудар', CannonBarrage: 'Залп пушек', Drone: 'Дрон',
      InfiniteRenewal: 'Бескон. обновление', DeathStar: 'Звезда смерти', Stomp: 'Топот',
      GhostRush: 'Натиск призраков', RisingBlades: 'Клинки', GiantForge: 'Гигант. кузня',
      FiringSquad: 'Расстрел', BarrelRoll: 'Бочки', EternalLeaves: 'Вечные листья'
    };

    const RARITY_ORDER = ['Common', 'Rare', 'Epic', 'Legendary', 'Ultimate', 'Mythic', 'Heroic', 'Infinite', 'Eternal'];
    const RARITY_RU = {
      Common: 'Обычн.', Rare: 'Редк.', Epic: 'Эпич.', Legendary: 'Легенд.',
      Ultimate: 'Ультим.', Mythic: 'Мифич.', Heroic: 'Героич.',
      Infinite: 'Бескон.', Eternal: 'Вечн.'
    };
    const SKIN_SLOTS = [
      { slot: 'Weapon', type: 'Weapon', label: 'Оружие' },
      { slot: 'Helmet', type: 'Helmet', label: 'Шлем' },
      { slot: 'Body', type: 'Armour', label: 'Броня' }
    ];

    function formatNodeName(type) {
      if (NODE_RU[type]) return NODE_RU[type];
      return String(type || 'Узел').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    }

    function getPersonalNodeMax(node, nodeData, libs) {
      const tier = node.Tier ?? 0;
      const valLib = libs?.playerTechTreeNodeValuesLibrary?.[node.Type];
      const rawNode = libs?.techNodesLibrary?.[node.Type];
      const cands = [
        node.MaxLevel, node.maxLevel, node.MaxUpgradeLevel,
        nodeData?.MaxLevelByTier?.[tier],
        nodeData?.StatsByTier?.[tier]?.[0]?.MaxLevel,
        nodeData?.MaxLevel,
        nodeData?.Stats?.[0]?.MaxLevel,
        valLib?.MaxLevel,
        rawNode?.MaxLevel
      ];
      for (const c of cands) if (typeof c === 'number' && c > 0) return Math.floor(c);
      return 999;
    }

    function calcPersonalTreeProgress(treeKey, profile, libs) {
      const nodes = libs.techTreePositionLibrary?.[treeKey]?.Nodes || [];
      const levels = profile.techTree?.[treeKey] || {};
      let cur = 0, max = 0;
      for (const node of nodes) {
        const m = getPersonalNodeMax(node, libs.techTreeLibrary?.[node.Type], libs);
        const l = Math.max(0, Number(levels[node.Id]) || 0);
        if (m < 999) {
          cur += Math.min(l, m);
          max += m;
        }
      }
      return { cur, max, pct: max > 0 ? (cur / max) * 100 : 0 };
    }

    function calcClanTreeProgress(profile, libs) {
      const guildPos = libs.guildTechTreePositionLibrary || {};
      const guildUpgrade = libs.guildTechTreeUpgradeLibrary || {};
      const levels = profile.techTree?.Clan || {};
      let cur = 0, max = 0, infExtra = 0, id = 0;
      for (const cat of Object.keys(guildPos)) {
        for (const nodeType of (guildPos[cat]?.Nodes || [])) {
          const baseMax = clanNodeMaxLevel(guildUpgrade[nodeType]);
          const l = Math.max(0, Number(levels[id++]) || 0);
          if (baseMax > 0) {
            cur += Math.min(l, baseMax);
            max += baseMax;
            if (l > baseMax) infExtra += (l - baseMax);
          }
        }
      }
      return { cur, max, infExtra, pct: max > 0 ? (cur / max) * 100 : 0 };
    }

    function formatTechVal(val, stat) {
      if (!val) return '0';
      const stType = stat?.StatNode?.UniqueStat?.StatType;
      const nature = stat?.StatNode?.UniqueStat?.StatNature;
      if (stType === 'MaxLevel' || (nature === 'Additive' && Math.abs(val) >= 1)) return `+${fmt(val, 2)}`;
      return `+${fmt(val * 100, 1)}%`;
    }

    function checkNodeReqs(nodesById, levels, nodeId, visited = new Set()) {
      if (visited.has(nodeId)) return false;
      const node = nodesById.get(nodeId);
      if (!node) return false;
      visited.add(nodeId);
      for (const reqId of (node.Requirements || [])) {
        if (!(Number(levels[reqId]) > 0) || !checkNodeReqs(nodesById, levels, reqId, visited)) {
          visited.delete(nodeId);
          return false;
        }
      }
      visited.delete(nodeId);
      return true;
    }

    function unlockNodePath(nodesById, levels, nodeId, visited = new Set()) {
      if (visited.has(nodeId)) return;
      visited.add(nodeId);
      const node = nodesById.get(nodeId);
      if (!node) return;
      for (const reqId of (node.Requirements || [])) {
        if (!(Number(levels[reqId]) > 0)) levels[reqId] = 1;
        unlockNodePath(nodesById, levels, reqId, visited);
      }
    }

    function computeTreeLayout(nodes) {
      const NODE_W = 104, NODE_H = 74, GAP_X = 18, GAP_Y = 26, PAD = 18;
      const byId = new Map(nodes.map(n => [n.Id, n]));
      const readRawXY = n => {
        if (n.Position && typeof n.Position.X === 'number' && typeof n.Position.Y === 'number') return { x: n.Position.X, y: n.Position.Y };
        if (n.Pos && typeof n.Pos.X === 'number' && typeof n.Pos.Y === 'number') return { x: n.Pos.X, y: n.Pos.Y };
        if (typeof n.X === 'number' && typeof n.Y === 'number') return { x: n.X, y: n.Y };
        if (typeof n.Col === 'number' && typeof n.Row === 'number') return { x: n.Col, y: n.Row };
        return null;
      };

      const rawMap = new Map();
      let hasAllRaw = nodes.length > 0;
      for (const n of nodes) {
        const pt = readRawXY(n);
        if (pt) rawMap.set(n.Id, pt);
        else hasAllRaw = false;
      }

      const positions = new Map();
      if (hasAllRaw) {
        let upCount = 0, downCount = 0;
        for (const n of nodes) {
          const cy = rawMap.get(n.Id).y;
          for (const r of (n.Requirements || [])) {
            if (!rawMap.has(r)) continue;
            const py = rawMap.get(r).y;
            if (py > cy) upCount++;
            else if (py < cy) downCount++;
          }
        }
        const flipY = upCount > downCount;
        const xs = [...new Set(nodes.map(n => Math.round(rawMap.get(n.Id).x * 100) / 100))].sort((a, b) => a - b);
        const ys = [...new Set(nodes.map(n => Math.round((flipY ? -rawMap.get(n.Id).y : rawMap.get(n.Id).y) * 100) / 100))].sort((a, b) => a - b);
        const xIdx = new Map(xs.map((v, i) => [v, i]));
        const yIdx = new Map(ys.map((v, i) => [v, i]));
        for (const n of nodes) {
          const pt = rawMap.get(n.Id);
          const rx = Math.round(pt.x * 100) / 100;
          const ry = Math.round((flipY ? -pt.y : pt.y) * 100) / 100;
          positions.set(n.Id, {
            x: PAD + xIdx.get(rx) * (NODE_W + GAP_X),
            y: PAD + yIdx.get(ry) * (NODE_H + GAP_Y)
          });
        }
      } else {
        const depthMemo = new Map();
        const getDepth = (id, stack = new Set()) => {
          if (depthMemo.has(id)) return depthMemo.get(id);
          if (stack.has(id)) return 0;
          stack.add(id);
          const n = byId.get(id);
          let d = 0;
          for (const r of (n?.Requirements || [])) {
            if (byId.has(r)) d = Math.max(d, getDepth(r, stack) + 1);
          }
          stack.delete(id);
          depthMemo.set(id, d);
          return d;
        };
        const rows = new Map();
        for (const n of nodes) {
          const d = getDepth(n.Id);
          if (!rows.has(d)) rows.set(d, []);
          rows.get(d).push(n);
        }
        const sortedDepths = [...rows.keys()].sort((a, b) => a - b);
        const maxCols = Math.max(1, ...sortedDepths.map(d => rows.get(d).length));
        const totalW = maxCols * NODE_W + (maxCols - 1) * GAP_X;
        const colOf = new Map();
        for (const d of sortedDepths) {
          const row = rows.get(d);
          row.sort((a, b) => {
            const avg = item => {
              const reqs = (item.Requirements || []).filter(r => colOf.has(r));
              return reqs.length ? reqs.reduce((s, r) => s + colOf.get(r), 0) / reqs.length : item.Id;
            };
            return avg(a) - avg(b) || a.Id - b.Id;
          });
          const rowW = row.length * NODE_W + (row.length - 1) * GAP_X;
          const startX = PAD + (totalW - rowW) / 2;
          row.forEach((n, idx) => {
            colOf.set(n.Id, idx);
            positions.set(n.Id, {
              x: startX + idx * (NODE_W + GAP_X),
              y: PAD + d * (NODE_H + GAP_Y)
            });
          });
        }
      }

      let maxX = 0, maxY = 0;
      for (const p of positions.values()) {
        maxX = Math.max(maxX, p.x + NODE_W + PAD);
        maxY = Math.max(maxY, p.y + NODE_H + PAD);
      }
      return { positions, width: Math.max(320, maxX), height: Math.max(180, maxY), nodeW: NODE_W, nodeH: NODE_H };
    }

    function applyTheme(mode) {
      document.documentElement.dataset.theme = mode;
      try { localStorage.setItem(THEME_KEY, mode); } catch {}
      const btn = document.getElementById('themeToggleBtn');
      if (btn) btn.textContent = mode === 'dark' ? '☀️' : '🌙';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', mode === 'dark' ? '#121817' : '#185749');
    }

    function initTheme() {
      let saved = null;
      try { saved = localStorage.getItem(THEME_KEY); } catch {}
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      applyTheme(saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light'));
      const btn = document.getElementById('themeToggleBtn');
      if (btn) {
        btn.onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      }
    }

    function initSwUpdateBanner() {
      if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
      let waitingSw = null;
      const showBanner = sw => {
        waitingSw = sw;
        const b = document.getElementById('updateBanner');
        if (b) b.hidden = false;
      };
      navigator.serviceWorker.getRegistration().then(reg => {
        if (!reg) return;
        if (reg.waiting) showBanner(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) showBanner(nw);
          });
        });
      }).catch(() => {});
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      });
      const btn = document.getElementById('reloadAppBtn');
      if (btn) {
        btn.onclick = () => {
          if (waitingSw) waitingSw.postMessage('SKIP_WAITING');
          else location.reload();
        };
      }
    }

    let ctx = null;
    let activeTab = 'trees';
    let activeTree = 'Forge';
    let treeViewMode = 'graph';
    let selectedNodeId = null;
    let treeSearch = '';
    let treeOnlyLeveled = false;
    let clanSearch = '';
    let skillSearch = '';
    let skillOnlyOwned = false;
    let suppressRefresh = false;
    let lastSnapAt = 0;
    let autoPushTimer = null;

    function isAutoPushEnabled() {
      try { return localStorage.getItem(AUTOPUSH_KEY) === '1'; } catch { return false; }
    }

    function hasGistToken() {
      try { return !!JSON.parse(localStorage.getItem(GIST_KEY) || '{}').token; } catch { return false; }
    }

    function scheduleAutoPush() {
      if (!ctx?.syncPush || !isAutoPushEnabled() || !hasGistToken()) return;
      clearTimeout(autoPushTimer);
      autoPushTimer = setTimeout(() => {
        const pushBtn = document.getElementById('hdrSyncPush');
        if (pushBtn) pushBtn.textContent = '⏳';
        Promise.resolve(ctx.syncPush({ auto: true })).then(r => {
          if (pushBtn && r === 'conflict') { pushBtn.textContent = '⚠'; setTimeout(() => { pushBtn.textContent = '⬆'; }, 2500); return; }
          if (pushBtn) pushBtn.textContent = '⬆';
        }).catch(() => { if (pushBtn) pushBtn.textContent = '⬆'; });
      }, 3000);
    }

    function initHeaderSync() {
      const cb = document.getElementById('gistAutoPush');
      if (cb) {
        cb.checked = isAutoPushEnabled();
        cb.onchange = () => {
          try { localStorage.setItem(AUTOPUSH_KEY, cb.checked ? '1' : '0'); } catch {}
        };
      }
      const openGistDetails = () => {
        const el = document.getElementById('gistToken')?.closest('details');
        if (el) { el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      };
      const pushBtn = document.getElementById('hdrSyncPush');
      const pullBtn = document.getElementById('hdrSyncPull');
      if (pushBtn) {
        pushBtn.onclick = async () => {
          if (!hasGistToken()) { openGistDetails(); return; }
          pushBtn.disabled = true; pushBtn.textContent = '⏳';
          try { const r = await ctx.syncPush(); pushBtn.textContent = r === true ? '✓' : (r === 'conflict' || r === 'cancelled' ? '⚠' : '⬆'); setTimeout(() => { pushBtn.textContent = '⬆'; }, 1400); }
          catch { pushBtn.textContent = '⬆'; }
          finally { pushBtn.disabled = false; }
        };
      }
      if (pullBtn) {
        pullBtn.onclick = async () => {
          if (!hasGistToken()) { openGistDetails(); return; }
          pullBtn.disabled = true; pullBtn.textContent = '⏳';
          try { await ctx.syncPull(); pullBtn.textContent = '✓'; setTimeout(() => { pullBtn.textContent = '⬇'; }, 1200); }
          catch { pullBtn.textContent = '⬇'; }
          finally { pullBtn.disabled = false; }
        };
      }
    }

    function snapshotOnce() {
      const now = Date.now();
      if (ctx?.pushSnapshot && now - lastSnapAt > 2500) ctx.pushSnapshot();
      lastSnapAt = now;
    }

    function notifyChange(rerenderBody = false) {
      if (!ctx) return;
      suppressRefresh = true;
      try {
        ctx.onChange();
      } finally {
        suppressRefresh = false;
      }
      scheduleAutoPush();
      updateLiveBar();
      if (rerenderBody) renderTabBody();
    }

    function updateLiveBar() {
      const bar = document.getElementById('peLiveBar');
      if (!bar || !ctx) return;
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      const st = calculateStats(profile, libs);
      const pForge = calcPersonalTreeProgress('Forge', profile, libs);
      const pPower = calcPersonalTreeProgress('Power', profile, libs);
      const pSkills = calcPersonalTreeProgress('SkillsPetTech', profile, libs);
      const pClan = calcClanTreeProgress(profile, libs);
      const clanExtra = pClan.infExtra > 0 ? ` +${pClan.infExtra}∞` : '';

      bar.innerHTML =
        `<div class="pe-live-row">` +
        `<span>Урон: <b>${fmtInt(st.totalDamage)}</b></span>` +
        `<span>DPS: <b>${fmtInt(st.realTotalDps)}</b></span>` +
        `<span>HP: <b>${fmtInt(st.totalHealth)}</b></span>` +
        `<span>Сила: <b>${fmtInt(st.power)}</b></span>` +
        `</div>` +
        `<div class="pe-prog-summary">` +
        `<span>Кузня: <b>${fmtPct1(pForge.pct)}</b></span>` +
        `<span>Сила: <b>${fmtPct1(pPower.pct)}</b></span>` +
        `<span>Навыки/петы: <b>${fmtPct1(pSkills.pct)}</b></span>` +
        `<span>Клан: <b>${fmtPct1(pClan.pct)}${clanExtra}</b></span>` +
        `</div>`;
    }

    function renderTreesTab(host) {
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      profile.techTree = profile.techTree || {};
      profile.techTree[activeTree] = profile.techTree[activeTree] || {};
      const levels = profile.techTree[activeTree];
      const treeData = libs.techTreePositionLibrary?.[activeTree];
      const nodes = [...(treeData?.Nodes || [])].sort((a, b) => (a.Tier ?? 0) - (b.Tier ?? 0) || a.Id - b.Id);
      const nodesById = new Map(nodes.map(n => [n.Id, n]));
      if (!nodesById.has(selectedNodeId)) selectedNodeId = nodes[0]?.Id ?? null;

      const progMap = {
        Forge: calcPersonalTreeProgress('Forge', profile, libs),
        Power: calcPersonalTreeProgress('Power', profile, libs),
        SkillsPetTech: calcPersonalTreeProgress('SkillsPetTech', profile, libs)
      };
      const curProg = progMap[activeTree];

      const headerHtml =
        `<div class="pe-subtabs">` +
        Object.entries(TREE_LABELS).map(([k, lbl]) =>
          `<button type="button" class="pe-subtab${activeTree === k ? ' active' : ''}" data-tree="${k}">${lbl} · ${fmtPct1(progMap[k].pct)}</button>`
        ).join('') +
        `<button type="button" class="pe-subtab pe-view-toggle" id="peTreeViewBtn" style="margin-left:auto">${treeViewMode === 'graph' ? '📋 Список' : '🌳 Ветки'}</button>` +
        `</div>` +
        `<div class="pe-progbar-box">` +
        `<div class="pe-progbar-top"><span><b>${TREE_LABELS[activeTree]}:</b> прокачано <b>${fmtPct1(curProg.pct)}</b></span><small>${curProg.cur} / ${curProg.max} ур.</small></div>` +
        `<div class="pe-progbar-track"><div class="pe-progbar-fill" style="width:${Math.min(100, curProg.pct).toFixed(2)}%"></div></div>` +
        `</div>`;

      const setNodeLvl = (id, nextVal, rerender) => {
        const node = nodesById.get(id);
        if (!node) return;
        const maxLvl = getPersonalNodeMax(node, libs.techTreeLibrary?.[node.Type], libs);
        const v = Math.max(0, Math.min(maxLvl, Math.floor(Number(nextVal) || 0)));
        snapshotOnce();
        if (v > 0) levels[id] = v; else delete levels[id];
        notifyChange(rerender);
      };

      if (treeViewMode === 'graph') {
        const layout = computeTreeLayout(nodes);
        const edgesHtml = [];
        for (const n of nodes) {
          const to = layout.positions.get(n.Id);
          if (!to) continue;
          const x2 = to.x + layout.nodeW / 2;
          const y2 = to.y;
          const childOn = (Number(levels[n.Id]) || 0) > 0;
          for (const reqId of (n.Requirements || [])) {
            const fr = layout.positions.get(reqId);
            if (!fr) continue;
            const x1 = fr.x + layout.nodeW / 2;
            const y1 = fr.y + layout.nodeH;
            const midY = (y1 + y2) / 2;
            const reqOn = (Number(levels[reqId]) || 0) > 0;
            const cls = reqOn && childOn ? 'edge-on' : (reqOn ? 'edge-avail' : 'edge-lock');
            edgesHtml.push(`<path class="pe-edge ${cls}" d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" />`);
          }
        }

        const tilesHtml = nodes.map(node => {
          const p = layout.positions.get(node.Id);
          if (!p) return '';
          const lvl = Number(levels[node.Id]) || 0;
          const nodeData = libs.techTreeLibrary?.[node.Type];
          const tier = node.Tier ?? 0;
          const tierStat = nodeData?.StatsByTier?.[tier]?.[0];
          const statMeta = nodeData?.Stats?.[0];
          const baseVal = tierStat?.Value ?? statMeta?.Value ?? 0;
          const inc = tierStat?.ValueIncrease ?? statMeta?.ValueIncrease ?? 0;
          const totalVal = lvl > 0 ? baseVal + Math.max(0, lvl - 1) * inc : 0;
          const maxLvl = getPersonalNodeMax(node, nodeData, libs);
          const reqsOk = checkNodeReqs(nodesById, levels, node.Id);
          const stateCls = lvl > 0 && !reqsOk
            ? 'is-warn'
            : (lvl >= maxLvl && maxLvl < 999 ? 'is-max' : (lvl > 0 ? 'is-on' : (reqsOk ? 'is-avail' : 'is-lock')));
          const selCls = node.Id === selectedNodeId ? ' is-selected' : '';
          const lvlTxt = maxLvl < 999 ? `${lvl}/${maxLvl}` : `ур.${lvl}`;
          return `<button type="button" class="pe-t-node ${stateCls}${selCls}" data-id="${node.Id}" style="left:${p.x}px;top:${p.y}px;width:${layout.nodeW}px;height:${layout.nodeH}px">
            <span class="pe-t-title">${esc(formatNodeName(node.Type))}</span>
            <span class="pe-t-lvl">${lvlTxt}</span>
            <span class="pe-t-val">${lvl > 0 ? formatTechVal(totalVal, statMeta) : (reqsOk ? 'доступно' : 'закрыто')}</span>
          </button>`;
        }).join('');

        let inspectorHtml = '<div class="pe-inspector"><small>Нажми на любой узел на ветке выше.</small></div>';
        if (selectedNodeId != null && nodesById.has(selectedNodeId)) {
          const node = nodesById.get(selectedNodeId);
          const lvl = Number(levels[node.Id]) || 0;
          const nodeData = libs.techTreeLibrary?.[node.Type];
          const tier = node.Tier ?? 0;
          const tierStat = nodeData?.StatsByTier?.[tier]?.[0];
          const statMeta = nodeData?.Stats?.[0];
          const baseVal = tierStat?.Value ?? statMeta?.Value ?? 0;
          const inc = tierStat?.ValueIncrease ?? statMeta?.ValueIncrease ?? 0;
          const totalVal = lvl > 0 ? baseVal + Math.max(0, lvl - 1) * inc : 0;
          const maxLvl = getPersonalNodeMax(node, nodeData, libs);
          const reqsOk = checkNodeReqs(nodesById, levels, node.Id);
          const missing = (node.Requirements || []).filter(r => !(Number(levels[r]) > 0));
          inspectorHtml = `<div class="pe-inspector">
            <div class="pe-insp-head">
              <div>
                <b>#${node.Id} ${esc(formatNodeName(node.Type))}</b>${tier ? ` <small>Тир ${tier + 1}</small>` : ''}
                <div class="pe-sub">Текущий бонус: <b>${lvl > 0 ? formatTechVal(totalVal, statMeta) : '0'}</b>${maxLvl < 999 ? ` · макс. ${maxLvl}` : ''}</div>
                ${!reqsOk && missing.length ? `<div class="pe-warn">⚠ Нужны узлы: #${missing.join(', #')} <button type="button" class="secondary mini pe-mini" id="peInspUnlock">Открыть путь</button></div>` : ''}
              </div>
              <div class="pe-ctrl pe-ctrl-wrap">
                <button type="button" class="secondary mini pe-mini pe-delta" data-set="0">0</button>
                <button type="button" class="secondary pe-step-btn pe-delta" data-delta="-1">−</button>
                <input type="number" class="pe-num" id="peInspNum" min="0" max="${maxLvl}" value="${lvl}">
                <button type="button" class="secondary pe-step-btn pe-delta" data-delta="1">+</button>
                <button type="button" class="secondary mini pe-mini pe-delta" data-delta="5">+5</button>
                <button type="button" class="secondary mini pe-mini pe-delta" data-delta="10">+10</button>
                ${maxLvl < 999 ? `<button type="button" class="secondary mini pe-mini pe-delta" data-set="${maxLvl}">Max</button>` : ''}
              </div>
            </div>
          </div>`;
        }

        const prevWrap = host.querySelector('.pe-tree-wrap');
        const keepScroll = prevWrap ? { left: prevWrap.scrollLeft, top: prevWrap.scrollTop } : null;

        host.innerHTML =
          headerHtml +
          inspectorHtml +
          `<div class="pe-tree-wrap"><div class="pe-tree-canvas" style="width:${layout.width}px;height:${layout.height}px">` +
          `<svg class="pe-tree-svg" width="${layout.width}" height="${layout.height}">${edgesHtml.join('')}</svg>` +
          tilesHtml +
          `</div></div>`;

        const newWrap = host.querySelector('.pe-tree-wrap');
        if (newWrap && keepScroll) { newWrap.scrollLeft = keepScroll.left; newWrap.scrollTop = keepScroll.top; }

        host.querySelectorAll('.pe-t-node').forEach(btn => {
          btn.onclick = () => {
            selectedNodeId = Number(btn.dataset.id);
            renderTabBody();
          };
        });
        host.querySelectorAll('.pe-delta').forEach(btn => {
          btn.onclick = () => {
            const cur = Number(levels[selectedNodeId]) || 0;
            const next = btn.dataset.set !== undefined ? Number(btn.dataset.set) : cur + Number(btn.dataset.delta);
            setNodeLvl(selectedNodeId, next, true);
          };
        });
        const numInp = host.querySelector('#peInspNum');
        if (numInp) numInp.onchange = () => setNodeLvl(selectedNodeId, numInp.value, true);
        const unlBtn = host.querySelector('#peInspUnlock');
        if (unlBtn) unlBtn.onclick = () => { snapshotOnce(); unlockNodePath(nodesById, levels, selectedNodeId); notifyChange(true); };
      } else {
        const q = treeSearch.trim().toLowerCase();
        const filtered = nodes.filter(node => {
          const lvl = Number(levels[node.Id]) || 0;
          if (treeOnlyLeveled && lvl <= 0) return false;
          if (!q) return true;
          return formatNodeName(node.Type).toLowerCase().includes(q) || String(node.Type || '').toLowerCase().includes(q) || String(node.Id) === q;
        });
        const rowsHtml = filtered.map(node => {
          const lvl = Number(levels[node.Id]) || 0;
          const nodeData = libs.techTreeLibrary?.[node.Type];
          const tier = node.Tier ?? 0;
          const tierStat = nodeData?.StatsByTier?.[tier]?.[0];
          const statMeta = nodeData?.Stats?.[0];
          const totalVal = lvl > 0 ? (tierStat?.Value ?? statMeta?.Value ?? 0) + Math.max(0, lvl - 1) * (tierStat?.ValueIncrease ?? statMeta?.ValueIncrease ?? 0) : 0;
          const maxLvl = getPersonalNodeMax(node, nodeData, libs);
          const reqsOk = checkNodeReqs(nodesById, levels, node.Id);
          const missing = (node.Requirements || []).filter(r => !(Number(levels[r]) > 0));
          const warnHtml = lvl > 0 && !reqsOk
            ? `<div class="pe-warn">⚠ Нужны узлы #${missing.join(', #')} <button type="button" class="secondary mini pe-mini pe-unlock" data-id="${node.Id}">Открыть путь</button></div>`
            : '';
          return `<div class="pe-row">
            <div class="pe-info">
              <div class="pe-name"><b>#${node.Id}</b> ${esc(formatNodeName(node.Type))}${tier ? ` <small>T${tier + 1}</small>` : ''}</div>
              <div class="pe-sub">Бонус: <span>${lvl > 0 ? formatTechVal(totalVal, statMeta) : '0'}</span>${maxLvl < 999 ? ` · макс. ${maxLvl}` : ''}</div>
              ${warnHtml}
            </div>
            <div class="pe-ctrl">
              <button type="button" class="secondary pe-step-btn" data-delta="-1" data-id="${node.Id}">−</button>
              <input type="number" class="pe-num" data-id="${node.Id}" min="0" max="${maxLvl}" value="${lvl}">
              <button type="button" class="secondary pe-step-btn" data-delta="1" data-id="${node.Id}">+</button>
              <button type="button" class="secondary mini pe-mini pe-step-btn" data-delta="5" data-id="${node.Id}">+5</button>
              <button type="button" class="secondary mini pe-mini pe-step-btn" data-delta="10" data-id="${node.Id}">+10</button>
            </div>
          </div>`;
        }).join('') || '<p><small>Ничего не найдено.</small></p>';

        host.innerHTML =
          headerHtml +
          `<div class="pe-toolbar">` +
          `<input id="peTreeSearch" type="text" placeholder="Поиск узла..." value="${esc(treeSearch)}">` +
          `<label class="checkinline" style="margin:0"><input id="peTreeLeveled" type="checkbox"${treeOnlyLeveled ? ' checked' : ''}> Только прокачанные</label>` +
          `</div><div class="pe-list">${rowsHtml}</div>`;

        const sEl = host.querySelector('#peTreeSearch');
        if (sEl) sEl.oninput = () => { treeSearch = sEl.value; renderTabBody(); const n = host.querySelector('#peTreeSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
        const cEl = host.querySelector('#peTreeLeveled');
        if (cEl) cEl.onchange = () => { treeOnlyLeveled = cEl.checked; renderTabBody(); };
        host.querySelectorAll('.pe-step-btn').forEach(b => {
          b.onclick = () => setNodeLvl(Number(b.dataset.id), (Number(levels[Number(b.dataset.id)]) || 0) + Number(b.dataset.delta), true);
        });
        host.querySelectorAll('.pe-num').forEach(inp => {
          inp.onchange = () => setNodeLvl(Number(inp.dataset.id), inp.value, true);
        });
        host.querySelectorAll('.pe-unlock').forEach(b => {
          b.onclick = () => { snapshotOnce(); unlockNodePath(nodesById, levels, Number(b.dataset.id)); notifyChange(true); };
        });
      }

      host.querySelectorAll('.pe-subtab[data-tree]').forEach(b => {
        b.onclick = () => { activeTree = b.dataset.tree; selectedNodeId = null; renderTabBody(); };
      });
      const vBtn = host.querySelector('#peTreeViewBtn');
      if (vBtn) vBtn.onclick = () => { treeViewMode = treeViewMode === 'graph' ? 'list' : 'graph'; renderTabBody(); };
    }

    function renderClanTab(host) {
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      profile.techTree = profile.techTree || {};
      profile.techTree.Clan = profile.techTree.Clan || {};
      const levels = profile.techTree.Clan;
      const guildPos = libs.guildTechTreePositionLibrary || {};
      const guildUpgrade = libs.guildTechTreeUpgradeLibrary || {};
      const { caps, treeMaxed } = clanNodeCaps(guildPos, guildUpgrade, levels);
      const clanProg = calcClanTreeProgress(profile, libs);
      const q = clanSearch.trim().toLowerCase();

      let globalId = 0;
      const groups = [];
      for (const cat of Object.keys(guildPos)) {
        const items = [];
        for (const nodeType of (guildPos[cat]?.Nodes || [])) {
          const id = globalId++;
          const def = guildUpgrade[nodeType];
          const lvl = Number(levels[id]) || 0;
          const cap = caps.get(id) ?? clanNodeMaxLevel(def);
          const baseMax = clanNodeMaxLevel(def);
          const inf = isInfiniteClanNode(def);
          const name = formatNodeName(nodeType);
          if (!q || name.toLowerCase().includes(q) || nodeType.toLowerCase().includes(q) || String(id) === q) {
            items.push({ id, nodeType, name, def, lvl, cap, baseMax, inf });
          }
        }
        if (items.length) groups.push({ cat, items });
      }

      const bodyHtml = groups.map(g => {
        const rows = g.items.map(it => {
          const val = clanNodeValueAtLevel(it.def, it.lvl);
          const statMeta = libs.techTreeLibrary?.[it.nodeType]?.Stats?.[0];
          const maxLabel = treeMaxed && it.inf ? `${it.baseMax}+∞` : String(it.cap);
          return `<div class="pe-row">
            <div class="pe-info">
              <div class="pe-name"><b>#${it.id}</b> ${esc(it.name)}${it.inf ? ' <small>(∞)</small>' : ''}</div>
              <div class="pe-sub">Бонус: <span>${formatTechVal(val, statMeta)}</span> · макс. ${maxLabel}</div>
            </div>
            <div class="pe-ctrl pe-ctrl-wrap">
              <button type="button" class="secondary pe-step-btn" data-delta="-1" data-id="${it.id}">−</button>
              <input type="number" class="pe-num" data-id="${it.id}" min="0" max="${it.cap}" value="${it.lvl}">
              <button type="button" class="secondary pe-step-btn" data-delta="1" data-id="${it.id}">+</button>
              <button type="button" class="secondary mini pe-mini pe-step-btn" data-delta="5" data-id="${it.id}">+5</button>
              <button type="button" class="secondary mini pe-mini pe-step-btn" data-delta="10" data-id="${it.id}">+10</button>
              ${it.baseMax > 0 ? `<button type="button" class="secondary mini pe-mini pe-max" data-id="${it.id}" data-max="${it.baseMax}">Max</button>` : ''}
            </div>
          </div>`;
        }).join('');
        return `<div class="pe-cat"><h4>${esc(g.cat)}</h4>${rows}</div>`;
      }).join('') || '<p><small>Клановые узлы не найдены.</small></p>';

      const extraTxt = clanProg.infExtra > 0 ? ` (+${clanProg.infExtra} ∞)` : '';
      host.innerHTML =
        `<div class="pe-progbar-box">` +
        `<div class="pe-progbar-top"><span><b>Клан:</b> прокачано <b>${fmtPct1(clanProg.pct)}</b>${extraTxt}</span><small>${clanProg.cur} / ${clanProg.max} ур.</small></div>` +
        `<div class="pe-progbar-track"><div class="pe-progbar-fill" style="width:${Math.min(100, clanProg.pct).toFixed(2)}%"></div></div>` +
        `</div>` +
        `<div class="pe-toolbar">` +
        `<input id="peClanSearch" type="text" placeholder="Поиск в клановом дереве..." value="${esc(clanSearch)}">` +
        `<small>Клан-дерево закрыто: <b>${treeMaxed ? 'Да (∞ открыты)' : 'Нет'}</b></small>` +
        `</div><div class="pe-list">${bodyHtml}</div>`;

      const sEl = host.querySelector('#peClanSearch');
      if (sEl) sEl.oninput = () => { clanSearch = sEl.value; renderTabBody(); const n = host.querySelector('#peClanSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };

      const setClanLvl = (id, nextVal) => {
        const cap = caps.get(id) ?? 9999;
        const v = Math.max(0, Math.min(cap, Math.floor(Number(nextVal) || 0)));
        snapshotOnce();
        if (v > 0) levels[id] = v; else delete levels[id];
        notifyChange(true);
      };
      host.querySelectorAll('.pe-step-btn').forEach(b => {
        b.onclick = () => setClanLvl(Number(b.dataset.id), (Number(levels[Number(b.dataset.id)]) || 0) + Number(b.dataset.delta));
      });
      host.querySelectorAll('.pe-max').forEach(b => {
        b.onclick = () => setClanLvl(Number(b.dataset.id), Number(b.dataset.max));
      });
      host.querySelectorAll('.pe-num').forEach(inp => {
        inp.onchange = () => setClanLvl(Number(inp.dataset.id), inp.value);
      });
    }

    function renderEquipTab(host) {
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      const ages = [...new Set(Object.keys(libs.itemBalancingLibrary || {}).map(k => {
        const m = k.match(/'Age': (\d+)/);
        return m ? Number(m[1]) : -1;
      }).filter(a => a >= 0 && a < 100))].sort((a, b) => a - b);

      const subEntries = [];
      for (const [k, lbl] of Object.entries(STAT_NAMES)) if (libs.secondaryStatLibrary?.[k]) subEntries.push([k, lbl]);
      for (const k of Object.keys(libs.secondaryStatLibrary || {})) if (!STAT_NAMES[k]) subEntries.push([k, k]);

      const subOpts = (sel, allowEmpty) =>
        (allowEmpty ? `<option value=""${!sel ? ' selected' : ''}>Нет</option>` : '') +
        subEntries.map(([k, lbl]) => `<option value="${esc(k)}"${sel === k ? ' selected' : ''}>${esc(lbl)}</option>`).join('');

      const weaponModels = age => {
        if (WEAPONS_RU[age]) return WEAPONS_RU[age].map((lbl, idx) => [idx, lbl]);
        const out = [];
        for (let i = 0; i < 20; i++) {
          const row = libs.weaponLibrary?.[`{'Age': ${age}, 'Type': 'Weapon', 'Idx': ${i}}`];
          if (row) out.push([i, `Модель #${i + 1}`]);
        }
        return out.length ? out : [[0, 'Модель #1']];
      };

      const validIdx = (slot, age, pref) => {
        const type = SLOT_TO_JSON[slot] || slot;
        const lib = libs.itemBalancingLibrary || {};
        if (pref !== undefined && lib[`{'Age': ${age}, 'Type': '${type}', 'Idx': ${pref}}`]) return pref;
        for (let i = 0; i < 20; i++) if (lib[`{'Age': ${age}, 'Type': '${type}', 'Idx': ${i}}`]) return i;
        return 0;
      };

      const st = calculateStats(profile, libs);
      const itemsHtml = Object.entries(SLOTS).map(([slot, lbl]) => {
        const it = profile.items?.[slot] || { age: 0, level: 1, idx: 0, secondaryStats: [] };
        const s1 = it.secondaryStats?.[0] || { statId: '', value: 0 };
        const s2 = it.secondaryStats?.[1] || { statId: '', value: 0 };
        const maxLvl = Math.max(99, Math.round(st.maxItemLevels?.[slot] || 99));
        const ageOpts = ages.map(a => `<option value="${a}"${a === it.age ? ' selected' : ''}>${esc(AGE_NAMES[a] || ('Эпоха ' + (a + 1)))}</option>`).join('');
        const modelHtml = slot === 'Weapon'
          ? `<label>Модель<select class="pe-it-idx" data-slot="${slot}">${weaponModels(it.age).map(([i, n]) => `<option value="${i}"${i === it.idx ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`
          : '';
        return `<div class="petbox" style="margin-top:8px">
          <h3>${lbl}</h3>
          <div class="grid">
            <label>Эпоха<select class="pe-it-age" data-slot="${slot}">${ageOpts}</select></label>
            ${modelHtml}
            <label>Уровень<input type="number" class="pe-it-lvl" data-slot="${slot}" min="1" max="${maxLvl}" value="${it.level || 1}"></label>
            <label>Сабстат 1<select class="pe-it-s1" data-slot="${slot}">${subOpts(s1.statId, true)}</select></label>
            <label>Процент 1<input type="text" inputmode="decimal" class="pe-it-v1" data-slot="${slot}" value="${s1.value || ''}"></label>
            <label>Сабстат 2<select class="pe-it-s2" data-slot="${slot}">${subOpts(s2.statId, true)}</select></label>
            <label>Процент 2<input type="text" inputmode="decimal" class="pe-it-v2" data-slot="${slot}" value="${s2.value || ''}"></label>
          </div>
        </div>`;
      }).join('');

      const mRars = RARITY_ORDER.filter(r => libs.mountUpgradeLibrary?.[r]);
      const m = profile.mount?.active;
      const ms1 = m?.secondaryStats?.[0] || { statId: '', value: 0 };
      const ms2 = m?.secondaryStats?.[1] || { statId: '', value: 0 };
      const mountHtml = `<div class="petbox" style="margin-top:10px">
        <h3>Активный маунт</h3>
        <div class="grid">
          <label>Редкость<select id="peMntRar"><option value=""${!m ? ' selected' : ''}>Без маунта</option>${mRars.map(r => `<option value="${r}"${m?.rarity === r ? ' selected' : ''}>${RARITY_RU[r] || r}</option>`).join('')}</select></label>
          ${m ? `
            <label>Уровень<input id="peMntLvl" type="number" min="1" max="150" value="${m.level || 1}"></label>
            <label>Сабстат 1<select id="peMntS1">${subOpts(ms1.statId, true)}</select></label>
            <label>Процент 1<input id="peMntV1" type="text" inputmode="decimal" value="${ms1.value || ''}"></label>
            <label>Сабстат 2<select id="peMntS2">${subOpts(ms2.statId, true)}</select></label>
            <label>Процент 2<input id="peMntV2" type="text" inputmode="decimal" value="${ms2.value || ''}"></label>
          ` : ''}
        </div>
      </div>`;

      const pRars = RARITY_ORDER.filter(r => libs.petUpgradeLibrary?.[r]);
      const pets = profile.pets?.active || [];
      const petModels = r => {
        const typeRu = { Damage: 'Атака', Health: 'Здоровье', Balanced: 'Баланс' };
        const out = [];
        for (const [k, v] of Object.entries(libs.petLibrary || {})) {
          const mm = k.match(/'Rarity': '([^']+)', 'Id': (\d+)/);
          if (mm && mm[1] === r) { const pid = Number(mm[2]); out.push([pid, window.ForgeNames?.petLabel ? window.ForgeNames.petLabel(r, pid, v.Type) : ('#' + (pid + 1) + ' (' + (typeRu[v.Type] || v.Type || '') + ')')]); }
        }
        return out.sort((a, b) => a[0] - b[0]);
      };
      const petsHtml = `<div class="petbox" style="margin-top:10px">
        <h3>Активные питомцы (${pets.length}/3)</h3>
        ${pets.map((p, idx) => {
          const ps1 = p.secondaryStats?.[0] || { statId: '', value: 0 };
          const ps2 = p.secondaryStats?.[1] || { statId: '', value: 0 };
          return `<div class="pe-cat">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
              <b>Слот #${idx + 1}</b>
              <button type="button" class="secondary mini pe-mini pe-pet-del" data-i="${idx}">Убрать</button>
            </div>
            <div class="grid" style="margin-top:6px">
              <label>Редкость<select class="pe-pet-rar" data-i="${idx}">${pRars.map(r => `<option value="${r}"${p.rarity === r ? ' selected' : ''}>${RARITY_RU[r] || r}</option>`).join('')}</select></label>
              <label>Модель<select class="pe-pet-id" data-i="${idx}">${petModels(p.rarity).map(([id, nm]) => `<option value="${id}"${Number(p.id) === id ? ' selected' : ''}>${esc(nm)}</option>`).join('')}</select></label>
              <label>Уровень<input type="number" class="pe-pet-lvl" data-i="${idx}" min="1" max="150" value="${p.level || 1}"></label>
              <label>Сабстат 1<select class="pe-pet-s1" data-i="${idx}">${subOpts(ps1.statId, true)}</select></label>
              <label>Процент 1<input type="text" inputmode="decimal" class="pe-pet-v1" data-i="${idx}" value="${ps1.value || ''}"></label>
              <label>Сабстат 2<select class="pe-pet-s2" data-i="${idx}">${subOpts(ps2.statId, true)}</select></label>
              <label>Процент 2<input type="text" inputmode="decimal" class="pe-pet-v2" data-i="${idx}" value="${ps2.value || ''}"></label>
            </div>
          </div>`;
        }).join('')}
        ${pets.length < 3 ? `<div class="actions"><button type="button" class="secondary mini pe-mini" id="peAddPetSlot">+ Добавить слот питомца</button></div>` : ''}
      </div>`;

      host.innerHTML = itemsHtml + mountHtml + petsHtml;

      const saveItemSlot = (slot, rerender) => {
        const age = Number(host.querySelector(`.pe-it-age[data-slot="${slot}"]`).value);
        const lvl = Math.max(1, Math.floor(Number(host.querySelector(`.pe-it-lvl[data-slot="${slot}"]`).value) || 1));
        const prev = profile.items?.[slot] || { rarity: 'Common' };
        const idxEl = host.querySelector(`.pe-it-idx[data-slot="${slot}"]`);
        const idx = slot === 'Weapon' && idxEl ? Number(idxEl.value) : validIdx(slot, age, prev.age === age ? prev.idx : undefined);
        const subs = [];
        const s1 = host.querySelector(`.pe-it-s1[data-slot="${slot}"]`).value;
        const v1 = Number(host.querySelector(`.pe-it-v1[data-slot="${slot}"]`).value.trim().replace(',', '.'));
        if (s1 && Number.isFinite(v1) && v1 > 0) subs.push({ statId: s1, value: v1 });
        const s2 = host.querySelector(`.pe-it-s2[data-slot="${slot}"]`).value;
        const v2 = Number(host.querySelector(`.pe-it-v2[data-slot="${slot}"]`).value.trim().replace(',', '.'));
        if (s2 && Number.isFinite(v2) && v2 > 0) subs.push({ statId: s2, value: v2 });
        snapshotOnce();
        profile.items[slot] = { ...prev, age, level: lvl, idx, secondaryStats: subs };
        notifyChange(rerender);
      };

      host.querySelectorAll('.pe-it-age').forEach(el => { el.onchange = () => saveItemSlot(el.dataset.slot, el.dataset.slot === 'Weapon'); });
      host.querySelectorAll('.pe-it-idx,.pe-it-lvl,.pe-it-s1,.pe-it-v1,.pe-it-s2,.pe-it-v2').forEach(el => {
        el.onchange = () => saveItemSlot(el.dataset.slot, false);
      });

      const saveMount = rerender => {
        const rar = host.querySelector('#peMntRar').value;
        snapshotOnce();
        profile.mount = profile.mount || { collection: {}, savedBuilds: [] };
        if (!rar) { profile.mount.active = null; notifyChange(true); return; }
        const prev = profile.mount.active || { id: 0, level: 1, secondaryStats: [] };
        const lvl = host.querySelector('#peMntLvl') ? Math.max(1, Math.floor(Number(host.querySelector('#peMntLvl').value) || 1)) : (prev.level || 1);
        const subs = [];
        if (host.querySelector('#peMntS1')) {
          const s1 = host.querySelector('#peMntS1').value;
          const v1 = Number(host.querySelector('#peMntV1').value.trim().replace(',', '.'));
          if (s1 && Number.isFinite(v1) && v1 > 0) subs.push({ statId: s1, value: v1 });
          const s2 = host.querySelector('#peMntS2').value;
          const v2 = Number(host.querySelector('#peMntV2').value.trim().replace(',', '.'));
          if (s2 && Number.isFinite(v2) && v2 > 0) subs.push({ statId: s2, value: v2 });
        } else subs.push(...(prev.secondaryStats || []));
        profile.mount.active = { rarity: rar, id: prev.id || 0, level: lvl, secondaryStats: subs };
        notifyChange(rerender);
      };
      host.querySelector('#peMntRar').onchange = () => saveMount(true);
      ['#peMntLvl', '#peMntS1', '#peMntV1', '#peMntS2', '#peMntV2'].forEach(sel => {
        const el = host.querySelector(sel);
        if (el) el.onchange = () => saveMount(false);
      });

      const savePetSlot = (idx, rerender) => {
        const rar = host.querySelector(`.pe-pet-rar[data-i="${idx}"]`).value;
        const idEl = host.querySelector(`.pe-pet-id[data-i="${idx}"]`);
        const pid = rerender ? (petModels(rar)[0]?.[0] ?? 0) : Number(idEl.value);
        const lvl = Math.max(1, Math.floor(Number(host.querySelector(`.pe-pet-lvl[data-i="${idx}"]`).value) || 1));
        const subs = [];
        const s1 = host.querySelector(`.pe-pet-s1[data-i="${idx}"]`).value;
        const v1 = Number(host.querySelector(`.pe-pet-v1[data-i="${idx}"]`).value.trim().replace(',', '.'));
        if (s1 && Number.isFinite(v1) && v1 > 0) subs.push({ statId: s1, value: v1 });
        const s2 = host.querySelector(`.pe-pet-s2[data-i="${idx}"]`).value;
        const v2 = Number(host.querySelector(`.pe-pet-v2[data-i="${idx}"]`).value.trim().replace(',', '.'));
        if (s2 && Number.isFinite(v2) && v2 > 0) subs.push({ statId: s2, value: v2 });
        snapshotOnce();
        profile.pets.active[idx] = { ...(profile.pets.active[idx] || { evolution: 0 }), rarity: rar, id: pid, level: lvl, secondaryStats: subs };
        notifyChange(rerender);
      };
      host.querySelectorAll('.pe-pet-rar').forEach(el => { el.onchange = () => savePetSlot(Number(el.dataset.i), true); });
      host.querySelectorAll('.pe-pet-id,.pe-pet-lvl,.pe-pet-s1,.pe-pet-v1,.pe-pet-s2,.pe-pet-v2').forEach(el => {
        el.onchange = () => savePetSlot(Number(el.dataset.i), false);
      });
      host.querySelectorAll('.pe-pet-del').forEach(btn => {
        btn.onclick = () => { snapshotOnce(); profile.pets.active.splice(Number(btn.dataset.i), 1); notifyChange(true); };
      });
      const addPet = host.querySelector('#peAddPetSlot');
      if (addPet) addPet.onclick = () => {
        snapshotOnce();
        profile.pets = profile.pets || { active: [], collection: {}, savedBuilds: [] };
        profile.pets.active.push({ rarity: 'Epic', id: 0, level: 1, evolution: 0, secondaryStats: [] });
        notifyChange(true);
      };
    }

    function renderSkillsTab(host) {
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      profile.skills = profile.skills || { equipped: [], collection: {}, passives: {} };
      profile.skills.passives = profile.skills.passives || {};
      profile.skills.equipped = profile.skills.equipped || [];
      const passives = profile.skills.passives;
      const equipped = profile.skills.equipped;
      const eqMap = new Map(equipped.map(s => [s.id, s]));
      const q = skillSearch.trim().toLowerCase();

      const allIds = Object.keys(libs.skillLibrary || {}).sort((a, b) => {
        const ra = RARITY_ORDER.indexOf(libs.skillLibrary[a]?.Rarity || 'Common');
        const rb = RARITY_ORDER.indexOf(libs.skillLibrary[b]?.Rarity || 'Common');
        return (ra - rb) || a.localeCompare(b);
      });

      const filtered = allIds.filter(id => {
        const lvl = Number(passives[id] || eqMap.get(id)?.level || 0);
        if (skillOnlyOwned && lvl <= 0) return false;
        if (!q) return true;
        return (SKILL_NAMES[id] || id).toLowerCase().includes(q) || id.toLowerCase().includes(q);
      });

      const activeSummary = equipped.length
        ? equipped.map(s => `${SKILL_NAMES[s.id] || s.id} (ур.${s.level})`).join(' · ')
        : 'ничего не надето';

      const rowsHtml = filtered.map(id => {
        const cfg = libs.skillLibrary[id];
        const rarity = cfg?.Rarity || 'Common';
        const lvl = Number(passives[id] || eqMap.get(id)?.level || 0);
        const isEq = eqMap.has(id);
        const pList = libs.skillPassiveLibrary?.[rarity]?.LevelStats || [];
        const maxLvl = Math.max(pList.length || 0, cfg?.DamagePerLevel?.length || 0, cfg?.HealthPerLevel?.length || 0, 100);
        let pDmg = 0, pHp = 0;
        if (lvl > 0 && pList[lvl - 1]?.Stats) {
          for (const st of pList[lvl - 1].Stats) {
            const t = st.StatNode?.UniqueStat?.StatType;
            if (t === 'Damage') pDmg += st.Value || 0;
            if (t === 'Health') pHp += st.Value || 0;
          }
        }
        return `<div class="pe-row">
          <div class="pe-info">
            <div class="pe-name">${esc(SKILL_NAMES[id] || id)} <small>[${RARITY_RU[rarity] || rarity}]</small>${isEq ? ' <span class="pe-badge">Активен</span>' : ''}</div>
            <div class="pe-sub">Пассивка: ${lvl > 0 ? `+${fmtInt(pDmg)} ур. / +${fmtInt(pHp)} HP` : 'не открыт'}</div>
          </div>
          <div class="pe-ctrl pe-ctrl-wrap">
            <button type="button" class="${isEq ? '' : 'secondary '}mini pe-mini pe-eq" data-id="${esc(id)}">${isEq ? 'Снять' : 'Надеть'}</button>
            <button type="button" class="secondary pe-step-btn" data-delta="-1" data-id="${esc(id)}">−</button>
            <input type="number" class="pe-num" data-id="${esc(id)}" min="0" max="${maxLvl}" value="${lvl}">
            <button type="button" class="secondary pe-step-btn" data-delta="1" data-id="${esc(id)}">+</button>
            <button type="button" class="secondary mini pe-mini pe-step-btn" data-delta="5" data-id="${esc(id)}">+5</button>
            <button type="button" class="secondary mini pe-mini pe-step-btn" data-delta="10" data-id="${esc(id)}">+10</button>
          </div>
        </div>`;
      }).join('') || '<p><small>Навыки не найдены.</small></p>';

      host.innerHTML =
        `<div class="pe-sub" style="margin-bottom:8px"><b>Активная тройка (${equipped.length}/3):</b> ${esc(activeSummary)}</div>` +
        `<div class="pe-toolbar">` +
        `<input id="peSkillSearch" type="text" placeholder="Поиск навыка..." value="${esc(skillSearch)}">` +
        `<label class="checkinline" style="margin:0"><input id="peSkillOwned" type="checkbox"${skillOnlyOwned ? ' checked' : ''}> Только открытые</label>` +
        `</div><div class="pe-list">${rowsHtml}</div>`;

      const sEl = host.querySelector('#peSkillSearch');
      if (sEl) sEl.oninput = () => { skillSearch = sEl.value; renderTabBody(); const n = host.querySelector('#peSkillSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
      const oEl = host.querySelector('#peSkillOwned');
      if (oEl) oEl.onchange = () => { skillOnlyOwned = oEl.checked; renderTabBody(); };

      const setSkillLvl = (id, nextVal) => {
        const cfg = libs.skillLibrary?.[id];
        const rarity = cfg?.Rarity || 'Common';
        const pList = libs.skillPassiveLibrary?.[rarity]?.LevelStats || [];
        const maxLvl = Math.max(pList.length || 0, cfg?.DamagePerLevel?.length || 0, cfg?.HealthPerLevel?.length || 0, 100);
        const v = Math.max(0, Math.min(maxLvl, Math.floor(Number(nextVal) || 0)));
        snapshotOnce();
        if (v > 0) passives[id] = v; else delete passives[id];
        const eqIdx = profile.skills.equipped.findIndex(s => s.id === id);
        if (eqIdx >= 0) {
          if (v > 0) profile.skills.equipped[eqIdx].level = v;
          else profile.skills.equipped.splice(eqIdx, 1);
        }
        notifyChange(true);
      };
      host.querySelectorAll('.pe-step-btn').forEach(b => {
        b.onclick = () => setSkillLvl(b.dataset.id, (Number(passives[b.dataset.id] || eqMap.get(b.dataset.id)?.level || 0)) + Number(b.dataset.delta));
      });
      host.querySelectorAll('.pe-num').forEach(inp => {
        inp.onchange = () => setSkillLvl(inp.dataset.id, inp.value);
      });
      host.querySelectorAll('.pe-eq').forEach(b => {
        b.onclick = () => {
          const id = b.dataset.id;
          const idx = profile.skills.equipped.findIndex(s => s.id === id);
          snapshotOnce();
          if (idx >= 0) profile.skills.equipped.splice(idx, 1);
          else {
            if (profile.skills.equipped.length >= 3) { alert('Уже надето 3 навыка — сначала сними один.'); return; }
            const lvl = Math.max(1, Number(passives[id]) || 1);
            passives[id] = lvl;
            profile.skills.equipped.push({ id, rarity: libs.skillLibrary?.[id]?.Rarity || 'Common', level: lvl, evolution: 0, ascensionLevel: 0 });
          }
          notifyChange(true);
        };
      });
    }

    function renderAscensionTab(host) {
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      profile.misc = profile.misc || {};
      const ascFields = [
        { key: 'forgeAscensionLevel', libKey: 'Forge', label: 'Вознесение кузни (экипировка)' },
        { key: 'petAscensionLevel', libKey: 'Pets', label: 'Вознесение питомцев' },
        { key: 'mountAscensionLevel', libKey: 'Mounts', label: 'Вознесение маунтов' },
        { key: 'skillAscensionLevel', libKey: 'Skills', label: 'Вознесение навыков' }
      ];
      const ascHtml = ascFields.map(f => {
        const list = libs.ascensionConfigsLibrary?.[f.libKey]?.AscensionConfigPerLevel || [];
        const cur = Number(profile.misc[f.key]) || 0;
        const opts = [`<option value="0"${cur === 0 ? ' selected' : ''}>0 (×1)</option>`];
        list.forEach((cfg, idx) => {
          const val = (cfg.StatContributions?.[0]?.Value ?? 0) + 1;
          opts.push(`<option value="${idx + 1}"${cur === idx + 1 ? ' selected' : ''}>${idx + 1} (×${fmtInt(val)})</option>`);
        });
        return `<label>${f.label}<select class="pe-asc" data-key="${f.key}">${opts.join('')}</select></label>`;
      }).join('');

      const fairy = profile.misc.fairy || { name: null, level: 1 };
      const st = calculateStats(profile, libs);
      let fairyDesc = 'Фея не выбрана.';
      if (fairy.name && SEASON_STATS[fairy.name]) {
        const cfg = SEASON_STATS[fairy.name];
        const summary = fairySummary(cfg, fairy.level || 1, x => fmt(x * 100, 1) + '%');
        fairyDesc = `${summary}. Сейчас даёт твоему комплекту: <b>+${fmt((st.fairyBonus?.granted || 0) * 100, 1)}%</b>.`;
      }

      host.innerHTML =
        `<div class="grid">${ascHtml}</div>` +
        `<div class="petbox" style="margin-top:12px"><h3>Сезонная фея и настройки</h3><div class="grid">` +
        `<label>Фея<select id="peFairyName">` +
        `<option value=""${!fairy.name ? ' selected' : ''}>Без феи</option>` +
        `<option value="Lora"${fairy.name === 'Lora' ? ' selected' : ''}>Lora (урон каждой 5-й атаки)</option>` +
        `<option value="Mira"${fairy.name === 'Mira' ? ' selected' : ''}>Mira (снижение крита от КД)</option>` +
        `<option value="Tira"${fairy.name === 'Tira' ? ' selected' : ''}>Tira (урон от % здоровья)</option>` +
        `</select></label>` +
        `<label>Уровень феи (1–20)<div class="pe-ctrl" style="margin-top:4px">` +
        `<button type="button" class="secondary pe-step-btn" id="peFairyDec">−</button>` +
        `<input id="peFairyLvl" type="number" class="pe-num" min="1" max="20" value="${fairy.level || 1}">` +
        `<button type="button" class="secondary pe-step-btn" id="peFairyInc">+</button>` +
        `</div></label></div>` +
        `<p style="font-size:13.5px;margin-top:8px">${fairyDesc}</p>` +
        `<label class="checkinline"><input id="peUseSkinWindup" type="checkbox"${profile.misc.useSkinWindup !== false ? ' checked' : ''}> Учитывать тайминги и дальность скина оружия</label>` +
        `</div>`;

      host.querySelectorAll('.pe-asc').forEach(sel => {
        sel.onchange = () => { snapshotOnce(); profile.misc[sel.dataset.key] = Number(sel.value) || 0; notifyChange(false); };
      });
      const updateFairy = (name, lvl) => {
        snapshotOnce();
        profile.misc.fairy = { name: name || null, level: Math.max(1, Math.min(20, Math.floor(Number(lvl) || 1))) };
        notifyChange(true);
      };
      host.querySelector('#peFairyName').onchange = e => updateFairy(e.target.value, host.querySelector('#peFairyLvl').value);
      host.querySelector('#peFairyLvl').onchange = e => updateFairy(host.querySelector('#peFairyName').value, e.target.value);
      host.querySelector('#peFairyDec').onclick = () => updateFairy(host.querySelector('#peFairyName').value, (profile.misc.fairy?.level || 1) - 1);
      host.querySelector('#peFairyInc').onclick = () => updateFairy(host.querySelector('#peFairyName').value, (profile.misc.fairy?.level || 1) + 1);
      host.querySelector('#peUseSkinWindup').onchange = e => { snapshotOnce(); profile.misc.useSkinWindup = e.target.checked; notifyChange(false); };
    }

    function renderSkinsTab(host) {
      const profile = ctx.getState().profile;
      const libs = ctx.getLibs();
      const effective = withArchivedSkins(profile);

      const cardsHtml = SKIN_SLOTS.map(({ slot, type, label }) => {
        const curSkin = effective.items?.[slot]?.skin || null;
        const rows = Object.values(libs.skinsLibrary || {})
          .filter(s => s?.SkinId?.Type === type)
          .sort((a, b) => (a.SkinId.Idx ?? 0) - (b.SkinId.Idx ?? 0));
        const opts = [`<option value=""${!curSkin ? ' selected' : ''}>Без скина</option>`];
        rows.forEach(r => {
          const idx = r.SkinId.Idx;
          opts.push(`<option value="${idx}"${curSkin && Number(curSkin.idx) === idx ? ' selected' : ''}>${esc(skinDisplayName(libs.skinsLibrary, type, idx))} (#${idx})</option>`);
        });
        let detailsHtml = '';
        if (curSkin) {
          const maxLvl = skinMaxLevel(libs.skinUpgradeLibrary, type, curSkin.idx) || 20;
          const inc = skinStatIncreasePerLevel(libs.skinUpgradeLibrary, type, curSkin.idx) || 0;
          const baseDmgPct = Math.round(((curSkin.stats?.Damage || 0) * 100) * 1000) / 1000;
          const baseHpPct = Math.round(((curSkin.stats?.Health || 0) * 100) * 1000) / 1000;
          const res = resolvedSkinStats(curSkin, libs.skinUpgradeLibrary, type);
          detailsHtml =
            `<div class="grid" style="margin-top:8px">` +
            `<label>Уровень (0–${maxLvl})<div class="pe-ctrl" style="margin-top:4px">` +
            `<button type="button" class="secondary pe-step-btn pe-sk-dec" data-slot="${slot}">−</button>` +
            `<input type="number" class="pe-num pe-sk-lvl" data-slot="${slot}" min="0" max="${maxLvl}" value="${curSkin.level || 0}">` +
            `<button type="button" class="secondary pe-step-btn pe-sk-inc" data-slot="${slot}">+</button>` +
            `</div></label>` +
            `<label>Базовый Урон (%)<input type="text" inputmode="decimal" class="pe-sk-dmg" data-slot="${slot}" value="${baseDmgPct}"></label>` +
            `<label>Базовое HP (%)<input type="text" inputmode="decimal" class="pe-sk-hp" data-slot="${slot}" value="${baseHpPct}"></label>` +
            `</div>` +
            `<div class="pe-sub" style="margin-top:6px">С учётом уровня (+${fmt(inc * 100, 2)}%/ур.): <b>Урон +${fmt((res.Damage || 0) * 100, 2)}% · HP +${fmt((res.Health || 0) * 100, 2)}%</b></div>`;
        }
        return `<div class="petbox" style="margin-top:10px"><h3>Скин: ${label}</h3><label>Выбранный скин<select class="pe-sk-idx" data-slot="${slot}">${opts.join('')}</select></label>${detailsHtml}</div>`;
      }).join('');

      const sets = activeSetTiers(effective.items, libs.skinsLibrary, libs.setsLibrary);
      const setsHtml = sets.length
        ? sets.map(t => `<li><b>${esc(setDisplayName(t.setId))}</b> (${t.pieces}/${setPieceCount(libs.skinsLibrary, t.setId) || t.requiredPieces}, тир ${t.requiredPieces}): Урон +${fmt((t.stats?.Damage || 0) * 100, 1)}% · HP +${fmt((t.stats?.Health || 0) * 100, 1)}%</li>`).join('')
        : '<li><small>Активных сетовых бонусов нет.</small></li>';

      host.innerHTML = cardsHtml + `<div class="petbox" style="margin-top:10px"><h3>Активные сетовые бонусы</h3><ul style="margin:4px 0 0 18px;padding:0">${setsHtml}</ul></div>`;

      const applySkinPatch = (slot, patchFn) => {
        const item = profile.items?.[slot];
        if (!item) return;
        const type = SLOT_TO_SKIN_TYPE[slot];
        const effSkin = withArchivedSkins(profile).items?.[slot]?.skin || null;
        snapshotOnce();
        const nextSkin = patchFn(effSkin ? structuredClone(effSkin) : null, type);
        if (!nextSkin) delete item.skin;
        else {
          if (nextSkin.savedId && profile.skins?.saved) {
            const arch = profile.skins.saved.find(s => s.id === nextSkin.savedId);
            if (arch && arch.idx === nextSkin.idx && arch.type === type) {
              arch.level = nextSkin.level; arch.stats = { ...(nextSkin.stats || {}) };
            } else delete nextSkin.savedId;
          }
          item.skin = nextSkin;
        }
        notifyChange(true);
      };
      host.querySelectorAll('.pe-sk-idx').forEach(sel => {
        sel.onchange = () => applySkinPatch(sel.dataset.slot, (prev, type) => {
          if (sel.value === '') return null;
          const idx = Number(sel.value);
          return { idx, type, stats: prev?.stats ? { ...prev.stats } : { Damage: 0.1, Health: 0.1 }, level: Math.min(prev?.level || 0, skinMaxLevel(libs.skinUpgradeLibrary, type, idx) || 20) };
        });
      });
      host.querySelectorAll('.pe-sk-dec,.pe-sk-inc').forEach(b => {
        b.onclick = () => applySkinPatch(b.dataset.slot, (prev, type) => {
          if (!prev) return null;
          prev.level = Math.max(0, Math.min(skinMaxLevel(libs.skinUpgradeLibrary, type, prev.idx) || 20, (prev.level || 0) + (b.classList.contains('pe-sk-inc') ? 1 : -1)));
          return prev;
        });
      });
      host.querySelectorAll('.pe-sk-lvl').forEach(inp => {
        inp.onchange = () => applySkinPatch(inp.dataset.slot, (prev, type) => {
          if (!prev) return null;
          prev.level = Math.max(0, Math.min(skinMaxLevel(libs.skinUpgradeLibrary, type, prev.idx) || 20, Math.floor(Number(inp.value) || 0)));
          return prev;
        });
      });
      const bindSkinStat = (sel, key) => host.querySelectorAll(sel).forEach(inp => {
        inp.onchange = () => {
          const pct = Number(inp.value.trim().replace(',', '.'));
          if (!Number.isFinite(pct) || pct < 0) return;
          applySkinPatch(inp.dataset.slot, prev => prev ? ({ ...prev, stats: { ...(prev.stats || {}), [key]: pct / 100 } }) : null);
        };
      });
      bindSkinStat('.pe-sk-dmg', 'Damage');
      bindSkinStat('.pe-sk-hp', 'Health');
    }

    function renderPresetsTab(host) {
      const st = ctx.getState();
      st.buildPresets = Array.isArray(st.buildPresets) ? st.buildPresets : [];
      const captureBuild = name => {
        const p = st.profile;
        return {
          id: 'bp_' + Date.now().toString(36),
          name: name.trim() || 'Сборка ' + (st.buildPresets.length + 1),
          savedAt: new Date().toLocaleDateString('ru-RU'),
          items: structuredClone(p.items || {}),
          petsActive: structuredClone(p.pets?.active || []),
          mountActive: structuredClone(p.mount?.active || null),
          skillsEquipped: structuredClone(p.skills?.equipped || []),
          fairy: structuredClone(p.misc?.fairy || { name: null, level: 1 })
        };
      };

      const listHtml = st.buildPresets.length
        ? st.buildPresets.map((bp, i) => {
            const sk = (bp.skillsEquipped || []).map(s => SKILL_NAMES[s.id] || s.id).join(', ') || 'без навыков';
            const fy = bp.fairy?.name ? `${bp.fairy.name} ур.${bp.fairy.level || 1}` : 'без феи';
            return `<div class="pe-row">
              <div class="pe-info">
                <div class="pe-name"><b>${esc(bp.name)}</b> <small>(${esc(bp.savedAt || '')})</small></div>
                <div class="pe-sub">Навыки: ${esc(sk)} · Фея: ${esc(fy)}</div>
              </div>
              <div class="pe-ctrl pe-ctrl-wrap">
                <button type="button" class="mini pe-mini pe-bp-load" data-i="${i}">Надеть</button>
                <button type="button" class="secondary mini pe-mini pe-bp-upd" data-i="${i}">Перезаписать</button>
                <button type="button" class="secondary mini pe-mini pe-bp-del" data-i="${i}">Удалить</button>
              </div>
            </div>`;
          }).join('')
        : '<p><small>Пресетов пока нет. Сохрани текущую сборку (например, «Кампания» или «Зомби-натиск»).</small></p>';

      host.innerHTML =
        `<div class="pe-toolbar">` +
        `<input id="pePresetName" type="text" placeholder="Название сборки (например: Кампания / Данжи)">` +
        `<button type="button" id="pePresetSaveBtn" class="mini pe-mini">+ Сохранить текущий билд</button>` +
        `</div>` +
        `<div class="pe-list">${listHtml}</div>`;

      host.querySelector('#pePresetSaveBtn').onclick = () => {
        const name = host.querySelector('#pePresetName').value;
        st.buildPresets.push(captureBuild(name));
        notifyChange(true);
      };
      host.querySelectorAll('.pe-bp-load').forEach(b => {
        b.onclick = () => {
          const bp = st.buildPresets[Number(b.dataset.i)];
          if (!bp) return;
          snapshotOnce();
          st.profile.items = structuredClone(bp.items);
          st.profile.pets = st.profile.pets || { active: [], collection: {}, savedBuilds: [] };
          st.profile.pets.active = structuredClone(bp.petsActive || []);
          st.profile.mount = st.profile.mount || { collection: {}, savedBuilds: [] };
          st.profile.mount.active = structuredClone(bp.mountActive || null);
          st.profile.skills = st.profile.skills || { equipped: [], collection: {}, passives: {} };
          st.profile.skills.equipped = structuredClone(bp.skillsEquipped || []);
          st.profile.misc = st.profile.misc || {};
          st.profile.misc.fairy = structuredClone(bp.fairy || { name: null, level: 1 });
          notifyChange(true);
        };
      });
      host.querySelectorAll('.pe-bp-upd').forEach(b => {
        b.onclick = () => {
          const i = Number(b.dataset.i);
          st.buildPresets[i] = captureBuild(st.buildPresets[i].name);
          notifyChange(true);
        };
      });
      host.querySelectorAll('.pe-bp-del').forEach(b => {
        b.onclick = () => { st.buildPresets.splice(Number(b.dataset.i), 1); notifyChange(true); };
      });
    }

    function renderTabBody() {
      const host = document.getElementById('peBody');
      if (!host || !ctx) return;
      if (activeTab === 'trees') renderTreesTab(host);
      else if (activeTab === 'clan') renderClanTab(host);
      else if (activeTab === 'equip') renderEquipTab(host);
      else if (activeTab === 'skills') renderSkillsTab(host);
      else if (activeTab === 'asc') renderAscensionTab(host);
      else if (activeTab === 'skins') renderSkinsTab(host);
      else if (activeTab === 'presets') renderPresetsTab(host);
    }

    function renderShell() {
      const root = document.getElementById('profileEditorRoot');
      if (!root || !ctx) return;
      const tabs = [
        ['trees', '🌳 Ветки'],
        ['clan', 'Клан'],
        ['equip', 'Снаряжение'],
        ['skills', 'Навыки'],
        ['asc', 'Вознес./Фея'],
        ['skins', 'Скины'],
        ['presets', 'Пресеты']
      ];
      root.innerHTML =
        `<div id="peLiveBar" class="stats pe-livebar"></div>` +
        `<div class="pe-tabs">` +
        tabs.map(([k, lbl]) => `<button type="button" class="pe-tab${activeTab === k ? ' active' : ''}" data-tab="${k}">${lbl}</button>`).join('') +
        `</div>` +
        `<div id="peBody" style="margin-top:10px"></div>`;
      root.querySelectorAll('.pe-tab').forEach(b => {
        b.onclick = () => {
          activeTab = b.dataset.tab;
          root.querySelectorAll('.pe-tab').forEach(x => x.classList.toggle('active', x.dataset.tab === activeTab));
          renderTabBody();
        };
      });
      updateLiveBar();
      renderTabBody();
    }

    initTheme();
    initSwUpdateBanner();

    window.ForgeProfileEditor = {
      mount(context) {
        ctx = context;
        initHeaderSync();
        const details = document.getElementById('profileEditorDetails');
        if (details) {
          details.addEventListener('toggle', () => {
            if (details.open && !document.getElementById('peBody')) renderShell();
            else if (details.open) { updateLiveBar(); renderTabBody(); }
          });
          if (details.open) renderShell();
        } else {
          renderShell();
        }
      },
      refresh(opts) {
        const dirty = opts ? opts.dirty !== false : true;
        if (dirty && !window.__fmSkipAutoPush) scheduleAutoPush();
        if (suppressRefresh || !ctx) return;
        const details = document.getElementById('profileEditorDetails');
        if (details && !details.open) return;
        if (!document.getElementById('peBody')) renderShell();
        else { updateLiveBar(); renderTabBody(); }
      }
    };
  })();
