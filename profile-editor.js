(function forgeProfileEditorModule() {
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
    const fmtInt = n => Math.round(Number(n || 0)).toLocaleString('ru-RU');

    const TREE_LABELS = {
      Forge: 'Кузня',
      Power: 'Сила',
      SkillsPetTech: 'Навыки и петы'
    };

    const NODE_RU = {
      WeaponBonus: 'Бонус оружия', HelmetBonus: 'Бонус шлема', BodyBonus: 'Бонус брони',
      GloveBonus: 'Бонус перчаток', BeltBonus: 'Бонус пояса', NecklaceBonus: 'Бонус ожерелья',
      RingBonus: 'Бонус кольца', ShoeBonus: 'Бонус обуви',
      PetBonusDamage: 'Урон питомцев', PetBonusHealth: 'HP питомцев',
      MountDamage: 'Урон маунта', MountHealth: 'HP маунта',
      SkillPassiveDamage: 'Пассивный урон навыков', SkillPassiveHealth: 'Пассивное HP навыков',
      SkillDamage: 'Урон/хил активных навыков',
      PlayerMoveSpeed: 'Скорость движения', PlayerAttackRange: 'Дальность атаки',
      MissionDamage: 'Урон в миссиях', MissionHealth: 'HP в миссиях',
      ClanWarDamage: 'Урон в клан-войнах', ClanWarHealth: 'HP в клан-войнах',
      HammerThiefDungeonDamage: 'Урон: Вор молотов', HammerThiefDungeonHealth: 'HP: Вор молотов',
      GhostTownDungeonDamage: 'Урон: Навыки', GhostTownDungeonHealth: 'HP: Навыки',
      InvasionDungeonDamage: 'Урон: Яйца', InvasionDungeonHealth: 'HP: Яйца',
      ZombieRushDungeonDamage: 'Урон: Зомби-натиск', ZombieRushDungeonHealth: 'HP: Зомби-натиск'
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

    function getPersonalNodeMax(node, nodeData) {
      const tier = node.Tier ?? 0;
      const cands = [
        node.MaxLevel, node.maxLevel,
        nodeData?.MaxLevelByTier?.[tier],
        nodeData?.StatsByTier?.[tier]?.[0]?.MaxLevel,
        nodeData?.MaxLevel,
        nodeData?.Stats?.[0]?.MaxLevel
      ];
      for (const c of cands) if (typeof c === 'number' && c > 0) return Math.floor(c);
      return 999;
    }

    function formatTechVal(val, stat) {
      if (!val) return '0';
      const stType = stat?.StatNode?.UniqueStat?.StatType;
      const nature = stat?.StatNode?.UniqueStat?.StatNature;
      if (stType === 'MaxLevel' || (nature === 'Additive' && Math.abs(val) >= 1)) {
        return `+${fmt(val, 2)}`;
      }
      return `+${fmt(val * 100, 2)}%`;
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

    let ctx = null;
    let activeTab = 'trees';
    let activeTree = 'Forge';
    let treeSearch = '';
    let treeOnlyLeveled = false;
    let clanSearch = '';
    let skillSearch = '';
    let skillOnlyOwned = false;
    let suppressRefresh = false;
    let lastSnapAt = 0;

    function snapshotOnce() {
      const now = Date.now();
      if (ctx?.pushSnapshot && now - lastSnapAt > 2500) {
        ctx.pushSnapshot();
      }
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
      updateLiveBar();
      if (rerenderBody) renderTabBody();
    }

    function updateLiveBar() {
      const bar = document.getElementById('peLiveBar');
      if (!bar || !ctx) return;
      const st = calculateStats(ctx.getState().profile, ctx.getLibs());
      bar.innerHTML =
        `<span>Урон: <b>${fmtInt(st.totalDamage)}</b></span>` +
        `<span>DPS: <b>${fmtInt(st.realTotalDps)}</b></span>` +
        `<span>HP: <b>${fmtInt(st.totalHealth)}</b></span>` +
        `<span>Сила: <b>${fmtInt(st.power)}</b></span>`;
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
      const q = treeSearch.trim().toLowerCase();

      const filtered = nodes.filter(node => {
        const lvl = Number(levels[node.Id]) || 0;
        if (treeOnlyLeveled && lvl <= 0) return false;
        if (!q) return true;
        const name = formatNodeName(node.Type).toLowerCase();
        return name.includes(q) || String(node.Type || '').toLowerCase().includes(q) || String(node.Id) === q;
      });

      const rowsHtml = filtered.map(node => {
        const lvl = Number(levels[node.Id]) || 0;
        const nodeData = libs.techTreeLibrary?.[node.Type];
        const tier = node.Tier ?? 0;
        const tierStat = nodeData?.StatsByTier?.[tier]?.[0];
        const statMeta = nodeData?.Stats?.[0];
        const baseVal = tierStat?.Value ?? statMeta?.Value ?? 0;
        const inc = tierStat?.ValueIncrease ?? statMeta?.ValueIncrease ?? 0;
        const totalVal = lvl > 0 ? baseVal + Math.max(0, lvl - 1) * inc : 0;
        const maxLvl = getPersonalNodeMax(node, nodeData);
        const reqsOk = checkNodeReqs(nodesById, levels, node.Id);
        const missing = (node.Requirements || []).filter(r => !(Number(levels[r]) > 0));
        const warnHtml = lvl > 0 && !reqsOk
          ? `<div class="pe-warn">⚠ Не учитывается: нужны узлы #${missing.join(', #')} <button type="button" class="secondary mini pe-mini pe-unlock" data-id="${node.Id}">Открыть путь</button></div>`
          : (!reqsOk && missing.length ? `<div class="pe-sub">Требует: #${missing.join(', #')}</div>` : '');

        return `<div class="pe-row" data-node="${node.Id}">
          <div class="pe-info">
            <div class="pe-name"><b>#${node.Id}</b> ${esc(formatNodeName(node.Type))}${tier ? ` <small>T${tier + 1}</small>` : ''}</div>
            <div class="pe-sub">Бонус: <span class="pe-val">${lvl > 0 ? formatTechVal(totalVal, statMeta) : '0'}</span>${maxLvl < 999 ? ` · макс. ${maxLvl}` : ''}</div>
            ${warnHtml}
          </div>
          <div class="pe-ctrl">
            <button type="button" class="secondary pe-step-btn" data-act="dec" data-id="${node.Id}">−</button>
            <input type="number" class="pe-num" data-id="${node.Id}" min="0" max="${maxLvl}" value="${lvl}">
            <button type="button" class="secondary pe-step-btn" data-act="inc" data-id="${node.Id}">+</button>
          </div>
        </div>`;
      }).join('') || '<p><small>Ничего не найдено.</small></p>';

      host.innerHTML =
        `<div class="pe-subtabs">` +
        Object.entries(TREE_LABELS).map(([k, lbl]) =>
          `<button type="button" class="pe-subtab${activeTree === k ? ' active' : ''}" data-tree="${k}">${lbl}</button>`
        ).join('') +
        `</div>` +
        `<div class="pe-toolbar">` +
        `<input id="peTreeSearch" type="text" placeholder="Поиск узла (например: Weapon, Pet, #12)..." value="${esc(treeSearch)}">` +
        `<label class="checkinline" style="margin:0"><input id="peTreeLeveled" type="checkbox"${treeOnlyLeveled ? ' checked' : ''}> Только прокачанные</label>` +
        `</div>` +
        `<div class="pe-list">${rowsHtml}</div>`;

      host.querySelectorAll('.pe-subtab').forEach(b => {
        b.onclick = () => { activeTree = b.dataset.tree; renderTabBody(); };
      });
      const sEl = host.querySelector('#peTreeSearch');
      if (sEl) sEl.oninput = () => { treeSearch = sEl.value; renderTabBody(); const n = host.querySelector('#peTreeSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
      const cEl = host.querySelector('#peTreeLeveled');
      if (cEl) cEl.onchange = () => { treeOnlyLeveled = cEl.checked; renderTabBody(); };

      const setNodeLvl = (id, nextVal, rerender) => {
        const node = nodesById.get(id);
        if (!node) return;
        const maxLvl = getPersonalNodeMax(node, libs.techTreeLibrary?.[node.Type]);
        const v = Math.max(0, Math.min(maxLvl, Math.floor(Number(nextVal) || 0)));
        snapshotOnce();
        if (v > 0) levels[id] = v; else delete levels[id];
        if (!rerender) {
          const row = host.querySelector(`.pe-row[data-node="${id}"]`);
          const nodeData = libs.techTreeLibrary?.[node.Type];
          const tier = node.Tier ?? 0;
          const tierStat = nodeData?.StatsByTier?.[tier]?.[0];
          const statMeta = nodeData?.Stats?.[0];
          const totalVal = v > 0 ? (tierStat?.Value ?? statMeta?.Value ?? 0) + Math.max(0, v - 1) * (tierStat?.ValueIncrease ?? statMeta?.ValueIncrease ?? 0) : 0;
          if (row) {
            const valEl = row.querySelector('.pe-val');
            if (valEl) valEl.textContent = v > 0 ? formatTechVal(totalVal, statMeta) : '0';
            const inp = row.querySelector('.pe-num');
            if (inp && document.activeElement !== inp) inp.value = String(v);
          }
        }
        notifyChange(rerender);
      };

      host.querySelectorAll('.pe-step-btn').forEach(b => {
        b.onclick = () => {
          const id = Number(b.dataset.id);
          const cur = Number(levels[id]) || 0;
          setNodeLvl(id, b.dataset.act === 'inc' ? cur + 1 : cur - 1, true);
        };
      });
      host.querySelectorAll('.pe-num').forEach(inp => {
        inp.oninput = () => setNodeLvl(Number(inp.dataset.id), inp.value, false);
        inp.onchange = () => setNodeLvl(Number(inp.dataset.id), inp.value, true);
      });
      host.querySelectorAll('.pe-unlock').forEach(b => {
        b.onclick = () => {
          snapshotOnce();
          unlockNodePath(nodesById, levels, Number(b.dataset.id));
          notifyChange(true);
        };
      });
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
          return `<div class="pe-row" data-cid="${it.id}">
            <div class="pe-info">
              <div class="pe-name"><b>#${it.id}</b> ${esc(it.name)}${it.inf ? ' <small>(∞)</small>' : ''}</div>
              <div class="pe-sub">Бонус: <span class="pe-val">${formatTechVal(val, statMeta)}</span> · макс. ${maxLabel}</div>
            </div>
            <div class="pe-ctrl">
              <button type="button" class="secondary pe-step-btn" data-act="dec" data-id="${it.id}">−</button>
              <input type="number" class="pe-num" data-id="${it.id}" min="0" max="${it.cap}" value="${it.lvl}">
              <button type="button" class="secondary pe-step-btn" data-act="inc" data-id="${it.id}">+</button>
              ${it.baseMax > 0 ? `<button type="button" class="secondary mini pe-mini pe-max" data-id="${it.id}" data-max="${it.baseMax}">Max</button>` : ''}
            </div>
          </div>`;
        }).join('');
        return `<div class="pe-cat"><h4>${esc(g.cat)}</h4>${rows}</div>`;
      }).join('') || '<p><small>Клановые узлы не найдены.</small></p>';

      host.innerHTML =
        `<div class="pe-toolbar">` +
        `<input id="peClanSearch" type="text" placeholder="Поиск в клановом дереве..." value="${esc(clanSearch)}">` +
        `<small>Клан-дерево закрыто на макс.: <b>${treeMaxed ? 'Да (∞ открыты)' : 'Нет'}</b></small>` +
        `</div>` +
        `<div class="pe-list">${bodyHtml}</div>`;

      const sEl = host.querySelector('#peClanSearch');
      if (sEl) sEl.oninput = () => { clanSearch = sEl.value; renderTabBody(); const n = host.querySelector('#peClanSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };

      const setClanLvl = (id, nextVal, rerender) => {
        const cap = caps.get(id) ?? 9999;
        const v = Math.max(0, Math.min(cap, Math.floor(Number(nextVal) || 0)));
        snapshotOnce();
        if (v > 0) levels[id] = v; else delete levels[id];
        if (!rerender) {
          const row = host.querySelector(`.pe-row[data-cid="${id}"]`);
          const found = groups.flatMap(g => g.items).find(x => x.id === id);
          if (row && found) {
            const val = clanNodeValueAtLevel(found.def, v);
            const statMeta = libs.techTreeLibrary?.[found.nodeType]?.Stats?.[0];
            const valEl = row.querySelector('.pe-val');
            if (valEl) valEl.textContent = formatTechVal(val, statMeta);
          }
        }
        notifyChange(rerender);
      };

      host.querySelectorAll('.pe-step-btn').forEach(b => {
        b.onclick = () => {
          const id = Number(b.dataset.id);
          const cur = Number(levels[id]) || 0;
          setClanLvl(id, b.dataset.act === 'inc' ? cur + 1 : cur - 1, true);
        };
      });
      host.querySelectorAll('.pe-max').forEach(b => {
        b.onclick = () => setClanLvl(Number(b.dataset.id), Number(b.dataset.max), true);
      });
      host.querySelectorAll('.pe-num').forEach(inp => {
        inp.oninput = () => setClanLvl(Number(inp.dataset.id), inp.value, false);
        inp.onchange = () => setClanLvl(Number(inp.dataset.id), inp.value, true);
      });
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
        return `<div class="pe-row" data-sid="${esc(id)}">
          <div class="pe-info">
            <div class="pe-name">${esc(SKILL_NAMES[id] || id)} <small>[${RARITY_RU[rarity] || rarity}]</small>${isEq ? ' <span class="pe-badge">Активен</span>' : ''}</div>
            <div class="pe-sub">Пассивка (база): <span class="pe-val">${lvl > 0 ? `+${fmtInt(pDmg)} ур. / +${fmtInt(pHp)} HP` : 'не открыт'}</span></div>
          </div>
          <div class="pe-ctrl">
            <button type="button" class="${isEq ? '' : 'secondary '}mini pe-mini pe-eq" data-id="${esc(id)}">${isEq ? 'Снять' : 'Надеть'}</button>
            <button type="button" class="secondary pe-step-btn" data-act="dec" data-id="${esc(id)}">−</button>
            <input type="number" class="pe-num" data-id="${esc(id)}" min="0" max="${maxLvl}" value="${lvl}">
            <button type="button" class="secondary pe-step-btn" data-act="inc" data-id="${esc(id)}">+</button>
          </div>
        </div>`;
      }).join('') || '<p><small>Навыки не найдены.</small></p>';

      host.innerHTML =
        `<div class="pe-sub" style="margin-bottom:8px"><b>Активная тройка (${equipped.length}/3):</b> ${esc(activeSummary)}</div>` +
        `<div class="pe-toolbar">` +
        `<input id="peSkillSearch" type="text" placeholder="Поиск навыка..." value="${esc(skillSearch)}">` +
        `<label class="checkinline" style="margin:0"><input id="peSkillOwned" type="checkbox"${skillOnlyOwned ? ' checked' : ''}> Только открытые</label>` +
        `</div>` +
        `<div class="pe-list">${rowsHtml}</div>`;

      const sEl = host.querySelector('#peSkillSearch');
      if (sEl) sEl.oninput = () => { skillSearch = sEl.value; renderTabBody(); const n = host.querySelector('#peSkillSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
      const oEl = host.querySelector('#peSkillOwned');
      if (oEl) oEl.onchange = () => { skillOnlyOwned = oEl.checked; renderTabBody(); };

      const setSkillLvl = (id, nextVal, rerender) => {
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
        notifyChange(rerender);
      };

      host.querySelectorAll('.pe-step-btn').forEach(b => {
        b.onclick = () => {
          const id = b.dataset.id;
          const cur = Number(passives[id] || eqMap.get(id)?.level || 0);
          setSkillLvl(id, b.dataset.act === 'inc' ? cur + 1 : cur - 1, true);
        };
      });
      host.querySelectorAll('.pe-num').forEach(inp => {
        inp.oninput = () => setSkillLvl(inp.dataset.id, inp.value, false);
        inp.onchange = () => setSkillLvl(inp.dataset.id, inp.value, true);
      });
      host.querySelectorAll('.pe-eq').forEach(b => {
        b.onclick = () => {
          const id = b.dataset.id;
          const idx = profile.skills.equipped.findIndex(s => s.id === id);
          snapshotOnce();
          if (idx >= 0) {
            profile.skills.equipped.splice(idx, 1);
          } else {
            if (profile.skills.equipped.length >= 3) {
              alert('Уже надето 3 навыка — сначала сними один из них.');
              return;
            }
            const lvl = Math.max(1, Number(passives[id]) || 1);
            passives[id] = lvl;
            profile.skills.equipped.push({
              id, rarity: libs.skillLibrary?.[id]?.Rarity || 'Common',
              level: lvl, evolution: 0, ascensionLevel: 0
            });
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
          const lvl = idx + 1;
          opts.push(`<option value="${lvl}"${cur === lvl ? ' selected' : ''}>${lvl} (×${fmtInt(val)})</option>`);
        });
        return `<label>${f.label}<select class="pe-asc" data-key="${f.key}">${opts.join('')}</select></label>`;
      }).join('');

      const fairy = profile.misc.fairy || { name: null, level: 1 };
      const st = calculateStats(profile, libs);
      let fairyDesc = 'Фея не выбрана.';
      if (fairy.name && SEASON_STATS[fairy.name]) {
        const cfg = SEASON_STATS[fairy.name];
        const summary = fairySummary(cfg, fairy.level || 1, x => fmt(x * 100, 1) + '%');
        const granted = st.fairyBonus?.granted || 0;
        fairyDesc = `${summary}. Сейчас даёт твоему комплекту: <b>+${fmt(granted * 100, 1)}%</b>.`;
      }

      host.innerHTML =
        `<div class="grid">${ascHtml}</div>` +
        `<div class="petbox" style="margin-top:12px">` +
        `<h3>Сезонная фея и настройки</h3>` +
        `<div class="grid">` +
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
        `</div></label>` +
        `</div>` +
        `<p style="font-size:13.5px;margin-top:8px">${fairyDesc}</p>` +
        `<label class="checkinline"><input id="peUseSkinWindup" type="checkbox"${profile.misc.useSkinWindup !== false ? ' checked' : ''}> Учитывать тайминги и дальность скина оружия (как в игре)</label>` +
        `</div>`;

      host.querySelectorAll('.pe-asc').forEach(sel => {
        sel.onchange = () => {
          snapshotOnce();
          profile.misc[sel.dataset.key] = Number(sel.value) || 0;
          notifyChange(false);
        };
      });
      const updateFairy = (name, lvl, rerender) => {
        snapshotOnce();
        profile.misc.fairy = { name: name || null, level: Math.max(1, Math.min(20, Math.floor(Number(lvl) || 1))) };
        notifyChange(rerender);
      };
      host.querySelector('#peFairyName').onchange = e => updateFairy(e.target.value, host.querySelector('#peFairyLvl').value, true);
      host.querySelector('#peFairyLvl').onchange = e => updateFairy(host.querySelector('#peFairyName').value, e.target.value, true);
      host.querySelector('#peFairyDec').onclick = () => updateFairy(host.querySelector('#peFairyName').value, (profile.misc.fairy?.level || 1) - 1, true);
      host.querySelector('#peFairyInc').onclick = () => updateFairy(host.querySelector('#peFairyName').value, (profile.misc.fairy?.level || 1) + 1, true);
      host.querySelector('#peUseSkinWindup').onchange = e => {
        snapshotOnce();
        profile.misc.useSkinWindup = e.target.checked;
        notifyChange(false);
      };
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
          const name = skinDisplayName(libs.skinsLibrary, type, idx);
          const sel = curSkin && Number(curSkin.idx) === idx ? ' selected' : '';
          opts.push(`<option value="${idx}"${sel}>${esc(name)} (#${idx})</option>`);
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

        return `<div class="petbox" style="margin-top:10px">
          <h3>Скин: ${label}</h3>
          <label>Выбранный скин<select class="pe-sk-idx" data-slot="${slot}">${opts.join('')}</select></label>
          ${detailsHtml}
        </div>`;
      }).join('');

      const sets = activeSetTiers(effective.items, libs.skinsLibrary, libs.setsLibrary);
      const setsHtml = sets.length
        ? sets.map(t => {
            const totalP = setPieceCount(libs.skinsLibrary, t.setId) || t.requiredPieces;
            const d = (t.stats?.Damage || 0) * 100;
            const h = (t.stats?.Health || 0) * 100;
            return `<li><b>${esc(setDisplayName(t.setId))}</b> (${t.pieces}/${totalP}, тир ${t.requiredPieces}): Урон +${fmt(d, 1)}% · HP +${fmt(h, 1)}%</li>`;
          }).join('')
        : '<li><small>Активных сетовых бонусов нет.</small></li>';

      host.innerHTML =
        cardsHtml +
        `<div class="petbox" style="margin-top:10px"><h3>Активные сетовые бонусы</h3><ul style="margin:4px 0 0 18px;padding:0">${setsHtml}</ul></div>`;

      const applySkinPatch = (slot, patchFn, rerender) => {
        const item = profile.items?.[slot];
        if (!item) return;
        const type = SLOT_TO_SKIN_TYPE[slot];
        const effSkin = withArchivedSkins(profile).items?.[slot]?.skin || null;
        snapshotOnce();
        const nextSkin = patchFn(effSkin ? structuredClone(effSkin) : null, type);
        if (!nextSkin) {
          delete item.skin;
        } else {
          if (nextSkin.savedId && profile.skins?.saved) {
            const arch = profile.skins.saved.find(s => s.id === nextSkin.savedId);
            if (arch && arch.idx === nextSkin.idx && arch.type === type) {
              arch.level = nextSkin.level;
              arch.stats = { ...(nextSkin.stats || {}) };
            } else {
              delete nextSkin.savedId;
            }
          }
          item.skin = nextSkin;
        }
        notifyChange(rerender);
      };

      host.querySelectorAll('.pe-sk-idx').forEach(sel => {
        sel.onchange = () => {
          const slot = sel.dataset.slot;
          const raw = sel.value;
          applySkinPatch(slot, (prev, type) => {
            if (raw === '') return null;
            const idx = Number(raw);
            const maxLvl = skinMaxLevel(libs.skinUpgradeLibrary, type, idx) || 20;
            return {
              idx, type,
              stats: prev?.stats ? { ...prev.stats } : { Damage: 0.1, Health: 0.1 },
              level: Math.min(prev?.level || 0, maxLvl)
            };
          }, true);
        };
      });
      host.querySelectorAll('.pe-sk-dec, .pe-sk-inc').forEach(b => {
        b.onclick = () => {
          const slot = b.dataset.slot;
          const delta = b.classList.contains('pe-sk-inc') ? 1 : -1;
          applySkinPatch(slot, (prev, type) => {
            if (!prev) return null;
            const maxLvl = skinMaxLevel(libs.skinUpgradeLibrary, type, prev.idx) || 20;
            prev.level = Math.max(0, Math.min(maxLvl, (prev.level || 0) + delta));
            return prev;
          }, true);
        };
      });
      host.querySelectorAll('.pe-sk-lvl').forEach(inp => {
        inp.onchange = () => {
          const slot = inp.dataset.slot;
          applySkinPatch(slot, (prev, type) => {
            if (!prev) return null;
            const maxLvl = skinMaxLevel(libs.skinUpgradeLibrary, type, prev.idx) || 20;
            prev.level = Math.max(0, Math.min(maxLvl, Math.floor(Number(inp.value) || 0)));
            return prev;
          }, true);
        };
      });
      const bindStatInput = (selector, statKey) => {
        host.querySelectorAll(selector).forEach(inp => {
          inp.onchange = () => {
            const slot = inp.dataset.slot;
            const pct = Number(inp.value.trim().replace(',', '.'));
            if (!Number.isFinite(pct) || pct < 0) return;
            applySkinPatch(slot, prev => {
              if (!prev) return null;
              prev.stats = { ...(prev.stats || {}), [statKey]: pct / 100 };
              return prev;
            }, true);
          };
        });
      };
      bindStatInput('.pe-sk-dmg', 'Damage');
      bindStatInput('.pe-sk-hp', 'Health');
    }

    function renderTabBody() {
      const host = document.getElementById('peBody');
      if (!host || !ctx) return;
      if (activeTab === 'trees') renderTreesTab(host);
      else if (activeTab === 'clan') renderClanTab(host);
      else if (activeTab === 'skills') renderSkillsTab(host);
      else if (activeTab === 'asc') renderAscensionTab(host);
      else if (activeTab === 'skins') renderSkinsTab(host);
    }

    function renderShell() {
      const root = document.getElementById('profileEditorRoot');
      if (!root || !ctx) return;
      const tabs = [
        ['trees', 'Деревья'],
        ['clan', 'Клан'],
        ['skills', 'Навыки'],
        ['asc', 'Вознесения / Фея'],
        ['skins', 'Скины']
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

    window.ForgeProfileEditor = {
      mount(context) {
        ctx = context;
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
      refresh() {
        if (suppressRefresh || !ctx) return;
        const details = document.getElementById('profileEditorDetails');
        if (details && !details.open) return;
        if (!document.getElementById('peBody')) renderShell();
        else { updateLiveBar(); renderTabBody(); }
      }
    };
  })();
