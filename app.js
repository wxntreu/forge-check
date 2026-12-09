(function runForgeAppV444() {
    const $ = id => document.getElementById(id);
    const escHtml = s => String(s || '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));

    const { calculateStats } = load('utils/statEngine.js');
    const { mainBattleWins, dungeonBattleWins } = load('utils/BattleSimulator.js');
    const { attackCycleTicks, attackIntervalSeconds } = load('utils/constants.js');
    const { cooldownBreakpoints, skillPhaseTicks } = load('engine/skills.js');
    const { TOTAL_DAMAGE_KEY, TOTAL_HEALTH_KEY, TOTAL_POWER_KEY } = load('types/statAttribution.js');

    const STORAGE_KEY = 'fm-forge-check-v4-state';
    const GIST_KEY = 'fm-forge-check-gist';
    const IDB_NAME = 'forge-check-db';
    const IDB_STORE = 'kv';

    const CAMP_MIN_DELTA = 0.005;
    const DUNG_MIN_DELTA = 0.0025;
    const BAL_MIN_DELTA = 0.004;
    const ROW_MIN_DELTA = 0.001;
    const DUNG_VETO_AVG = -0.05;
    const DUNG_VETO_SINGLE = -0.10;

    const SLOTS = {
      Belt: 'Пояс', Weapon: 'Оружие', Helmet: 'Шлем', Body: 'Броня',
      Shoe: 'Обувь', Gloves: 'Перчатки', Necklace: 'Ожерелье', Ring: 'Кольцо'
    };
    const SLOT_TO_JSON = { Body: 'Armour', Shoe: 'Shoes' };
    const RARITIES = ['Common', 'Rare', 'Epic', 'Legendary', 'Ultimate', 'Mythic', 'Heroic', 'Infinite', 'Eternal'];
    const RARITY_RU = {
      Common: 'Обычный', Rare: 'Редкий', Epic: 'Эпический', Legendary: 'Легендарный',
      Ultimate: 'Ультимативный', Mythic: 'Мифический', Heroic: 'Героический',
      Infinite: 'Бесконечный', Eternal: 'Вечный'
    };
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
    const PET_NAMES_RU = {
      Common: { 0: 'Курица', 1: 'Собака', 2: 'Кот', 3: 'Улитка', 4: 'Мышь', 5: 'Черепаха' },
      Rare: { 0: 'Ёж', 1: 'Медведь', 2: 'Страус', 3: 'Паук', 4: 'Скорпион' },
      Epic: { 0: 'Грифон', 1: 'Саблезуб', 2: 'Единорог', 3: 'Тигр', 4: 'Панда' },
      Legendary: { 0: 'Змей', 1: 'Цербер', 2: 'Кицунэ' },
      Ultimate: { 0: 'Электри', 1: 'Энт', 2: 'Зачарованный лось' },
      Mythic: { 0: 'Дракончик', 1: 'Джинн', 2: 'Призрачный тигр' },
      Heroic: { 0: 'Ховер-бот', 1: 'Кристальный голем', 2: 'Белый львёнок' },
      Infinite: { 0: 'Маска затмения', 1: 'Звёздный кит', 2: 'Чернильный олень' },
      Eternal: { 0: 'Призменный журавль', 1: 'Золотой огонёк', 2: 'Космическая медуза' }
    };
    const MOUNT_NAMES_RU = {
      Common: { 0: 'Кувшинка', 1: 'Лист лилии', 2: 'Коричневый лист' },
      Rare: { 0: 'Коричневый конь', 1: 'Динозавр', 2: 'Краб', 3: 'Черепаха' },
      Epic: { 0: 'Свинья', 1: 'Козёл' },
      Legendary: { 0: 'Байк', 1: 'Гигантская пчела' },
      Ultimate: { 0: 'Моноколесо-дроид', 1: 'Мини-дракон' },
      Mythic: { 0: 'Ховер-диск', 1: 'Ховерборд' },
      Heroic: { 0: 'Боевой слон', 1: 'Железный раптор' },
      Infinite: { 0: 'Небесный трон', 1: 'Череп-медведь' },
      Eternal: { 0: 'Призрачный скакун', 1: 'Нефритовый змей' }
    };
    const PET_TYPE_META = {
      Damage: 'Атака · 3:1',
      Balanced: 'Баланс · 2:2',
      Health: 'Здоровье · 1:3'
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
    const SCALING_STATS = new Set([
      'MeleeDamageMulti', 'RangedDamageMulti', 'DamageMulti', 'AttackSpeed',
      'CriticalChance', 'CriticalMulti', 'DoubleDamageChance', 'LifeSteal', 'SkillCooldownMulti'
    ]);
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
    const FAIRY_INFO = {
      Lora: 'Lora (+урон каждой 5-й атаки)',
      Mira: 'Mira (-входящий крит от КД)',
      Tira: 'Tira (+урон от % здоровья)'
    };
    const KNOWN_ENGINE_STATS = new Set([
      'DamageMulti', 'HealthMulti', 'MeleeDamageMulti', 'RangedDamageMulti',
      'CriticalChance', 'CriticalMulti', 'CriticalDamage', 'DoubleDamageChance',
      'AttackSpeed', 'LifeSteal', 'HealthRegen', 'BlockChance',
      'SkillCooldownMulti', 'TimerSpeed', 'SkillDamageMulti', 'SkillHealthMulti',
      'MoveSpeed', 'CriticalDamageReduction', 'NthAttackDamageMulti', 'AttackRange', 'ReflectChance'
    ]);
    const DIFF_SHORT = ['Обычн.', 'Сложн.', 'Кошмар'];
    const isSupportedFight = f => !!f;

    const fmt = (n, d = 1) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: d });
    const fmtInt = n => Math.round(n).toLocaleString('ru-RU');
    const fmtTime = ts => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const fmtDeltaPct = (a, b) => {
      if (!a) return '';
      const pct = ((b - a) / a) * 100;
      return ' (' + (pct >= 0 ? '+' : '') + fmt(pct, 1) + '%)';
    };

    function petDisplayLabel(rarity, id, type) {
      const name = PET_NAMES_RU[rarity]?.[id] || `Питомец #${id + 1}`;
      const meta = PET_TYPE_META[type] || type || '';
      return meta ? `${name} (${meta})` : name;
    }
    function mountDisplayName(rarity, id) {
      return MOUNT_NAMES_RU[rarity]?.[id] || `Маунт #${id + 1}`;
    }
    window.ForgeNames = { petLabel: petDisplayLabel, mountName: mountDisplayName, PET_NAMES_RU, MOUNT_NAMES_RU };

    function findProfileEditorRoot() {
      return $('profileEditor') || $('peRoot') ||
        document.querySelector('.pe-card, .pe-panel, .pe-node, .pe-box')?.closest('details, section, div') ||
        document.querySelector('details');
    }

    function snapshotEditorScrolls() {
      const root = findProfileEditorRoot();
      const scrollers = [];
      if (root) {
        [root, ...root.querySelectorAll('*')].forEach((el, idx) => {
          if (el.scrollTop > 0 || el.scrollLeft > 0) {
            scrollers.push({ idx, top: el.scrollTop, left: el.scrollLeft });
          }
        });
      }
      return scrollers;
    }

    function restoreEditorScrolls(scrollers, sx, sy) {
      const curRoot = findProfileEditorRoot();
      if (curRoot && scrollers.length) {
        const all = [curRoot, ...curRoot.querySelectorAll('*')];
        for (const s of scrollers) {
          if (all[s.idx]) {
            all[s.idx].scrollTop = s.top;
            all[s.idx].scrollLeft = s.left;
          }
        }
      }
      window.scrollTo(sx, sy);
    }

    function withScrollLock(fn) {
      const sx = window.scrollX, sy = window.scrollY;
      const bodyH = document.body.offsetHeight;
      const scrollers = snapshotEditorScrolls();
      document.body.style.minHeight = bodyH + 'px';
      let res;
      try {
        res = fn();
      } finally {
        restoreEditorScrolls(scrollers, sx, sy);
        requestAnimationFrame(() => {
          restoreEditorScrolls(scrollers, sx, sy);
          setTimeout(() => {
            restoreEditorScrolls(scrollers, sx, sy);
            document.body.style.minHeight = '';
          }, 90);
        });
      }
      return res;
    }
    window.__fmWithScrollLock = withScrollLock;

    function installEditorScrollGuard() {
      const host = document.body;
      if (!host || host.dataset.scrollGuarded === '1') return;
      host.dataset.scrollGuarded = '1';
      let lockTimer = null;
      const holdScroll = e => {
        if (!e.target?.closest?.('.pe-card, .pe-panel, .pe-node, .pe-box, #peRoot, #profileEditor, details')) return;
        const sx = window.scrollX, sy = window.scrollY;
        const bodyH = document.body.offsetHeight;
        const scrollers = snapshotEditorScrolls();
        document.body.style.minHeight = bodyH + 'px';
        clearTimeout(lockTimer);
        Promise.resolve().then(() => restoreEditorScrolls(scrollers, sx, sy));
        requestAnimationFrame(() => restoreEditorScrolls(scrollers, sx, sy));
        lockTimer = setTimeout(() => {
          restoreEditorScrolls(scrollers, sx, sy);
          document.body.style.minHeight = '';
        }, 160);
      };
      host.addEventListener('pointerdown', holdScroll, true);
      host.addEventListener('change', holdScroll, true);
    }

    let libs = null;
    let state = null;
    let historyStack = [];
    let candidateProfile = null;
    let candidateSummary = '';
    let candidateOnApply = null;
    let workerPool = null;
    let workersDisabled = false;
    let tesseractPromise = null;

    function idbOpen() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    async function idbGet(key) {
      try {
        const db = await idbOpen();
        return await new Promise((res, rej) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const r = tx.objectStore(IDB_STORE).get(key);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
      } catch { return null; }
    }
    async function idbSet(key, val) {
      try {
        const db = await idbOpen();
        await new Promise((res, rej) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          const r = tx.objectStore(IDB_STORE).put(val, key);
          r.onsuccess = () => res();
          r.onerror = () => rej(r.error);
        });
      } catch {}
    }

    function ensurePotionStageUi() {
      const potEl = $('f_pot');
      if (potEl) {
        const potRow = potEl.closest('tr') || potEl.closest('label') || potEl.closest('.fightrow');
        if (potRow) potRow.hidden = false;
        potEl.hidden = false;
        const forPot = document.querySelector('label[for="f_pot"]');
        if (forPot) forPot.hidden = false;
        return;
      }
      const anchor = $('f_egg')?.closest('tr') || $('f_egg')?.closest('label') || $('f_egg')?.parentElement;
      if (anchor) {
        const wrap = document.createElement('label');
        wrap.innerHTML = 'Зомби-натиск <input id="f_pot" type="text" value="5-1" class="autoselect">';
        anchor.insertAdjacentElement('afterend', wrap);
      }
    }

    function ensureV444Ui() {
      installEditorScrollGuard();
      ensurePotionStageUi();

      if (!$('gistRemoteBanner')) {
        const anchor = $('updateBanner') || $('rebuildBanner') || document.querySelector('.top');
        if (anchor) {
          const div = document.createElement('div');
          div.id = 'gistRemoteBanner';
          div.className = 'banner';
          div.hidden = true;
          div.innerHTML =
            '<b id="gistRemoteMsg">☁ В Gist найден более свежий профиль</b>' +
            '<div class="actions" style="margin-top:8px">' +
            '<button id="gistBannerPullBtn" type="button" class="mini">⬇ Загрузить свежий</button>' +
            '<button id="gistBannerHideBtn" type="button" class="secondary mini">Скрыть</button>' +
            '</div>';
          anchor.insertAdjacentElement('afterend', div);
        }
      }
      if (!$('priorityMode')) {
        const mb = document.querySelector('.modebar');
        if (mb) {
          const lbl = document.createElement('label');
          lbl.innerHTML = 'Приоритет вердикта <select id="priorityMode">' +
            '<option value="campaign">Кампания → Данжи</option>' +
            '<option value="balanced">Равноценно (50/50)</option>' +
            '<option value="dungeons">Фарм данжей → Кампания</option>' +
            '</select>';
          mb.appendChild(lbl);
        }
      }
      if ($('kind')) {
        const kindEl = $('kind');
        if (![...kindEl.options].some(o => o.value === 'mounts')) {
          const opt = new Option('Маунты (перебор)', 'mounts');
          const singleMountOpt = [...kindEl.options].find(o => o.value === 'mount');
          if (singleMountOpt && singleMountOpt.nextSibling) kindEl.insertBefore(opt, singleMountOpt.nextSibling);
          else kindEl.add(opt);
        }
        if (![...kindEl.options].some(o => o.value === 'fairy')) {
          kindEl.add(new Option('Фея (перебор)', 'fairy'));
        }
      }
      const eqEl = $('petsEqualizeLevel');
      if (eqEl) {
        const wrapLbl = eqEl.closest('label');
        const forLbl = document.querySelector('label[for="petsEqualizeLevel"]');
        if (wrapLbl) {
          wrapLbl.innerHTML = '<input type="checkbox" id="petsEqualizeLevel" checked> Переносить уровни заменяемых питомцев по слотам';
        } else if (forLbl) {
          forLbl.textContent = 'Переносить уровни заменяемых питомцев по слотам';
        } else if (eqEl.nextSibling && eqEl.nextSibling.nodeType === 3) {
          eqEl.nextSibling.textContent = ' Переносить уровни заменяемых питомцев по слотам';
        }
      }
      if (!$('mountsPoolBox') && $('petsPoolBox')) {
        const box = document.createElement('div');
        box.id = 'mountsPoolBox';
        box.className = 'box';
        box.hidden = true;
        box.innerHTML =
          '<div id="activeMountBox" style="margin-bottom:8px"></div>' +
          '<div class="row">' +
          '<label>Редкость выпавшего <select id="dropMountRarity"></select></label>' +
          '<label>Модель <select id="dropMountModel"></select></label>' +
          '<label>Уровень <input id="dropMountLevel" type="number" min="1" max="100" value="1" class="autoselect"></label>' +
          '</div>' +
          '<div class="row">' +
          '<label>Сабстат 1 <select id="dropMountStat1"></select></label>' +
          '<label id="dropMountRoll1box">Процент 1 (%) <input id="dropMountRoll1" type="text" inputmode="decimal" placeholder="15.0" class="autoselect"></label>' +
          '<label>Сабстат 2 <select id="dropMountStat2"></select></label>' +
          '<label id="dropMountRoll2box" hidden>Процент 2 (%) <input id="dropMountRoll2" type="text" inputmode="decimal" placeholder="10.0" class="autoselect"></label>' +
          '</div>' +
          '<div class="actions">' +
          '<button type="button" id="addDropMountBtn" class="secondary mini">+ Добавить на скамейку</button>' +
          '<button type="button" id="clearDropMountsBtn" class="secondary mini">Очистить скамейку</button>' +
          '</div>' +
          '<div id="droppedMountsList" style="margin-top:8px"></div>' +
          '<label class="checkinline"><input type="checkbox" id="mountsIncludeActive" checked> Учитывать текущего надетого маунта</label>' +
          '<label class="checkinline"><input type="checkbox" id="mountsEqualizeLevel" checked> Перенести уровень текущего маунта (сравнить на равном ур.)</label>' +
          '<div class="actions"><button type="button" id="runMountsOptBtn">Подобрать лучшего маунта</button></div>';
        $('petsPoolBox').insertAdjacentElement('afterend', box);
      }
      if (!$('fairyPoolBox') && $('skillsPoolBox')) {
        const fbox = document.createElement('div');
        fbox.id = 'fairyPoolBox';
        fbox.className = 'box';
        fbox.hidden = true;
        fbox.innerHTML =
          '<div id="activeFairySummary" style="margin-bottom:8px;font-size:13.5px"></div>' +
          '<div class="skillitem"><span><b>Lora</b> <small>(+урон каждой 5-й атаки)</small></span><label style="margin:0;width:110px">Ур. <input type="number" id="fairyLvlLora" min="1" max="20" value="1" class="autoselect" style="width:70px;margin:0;padding:4px 6px"></label></div>' +
          '<div class="skillitem"><span><b>Mira</b> <small>(-входящий крит от КД)</small></span><label style="margin:0;width:110px">Ур. <input type="number" id="fairyLvlMira" min="1" max="20" value="1" class="autoselect" style="width:70px;margin:0;padding:4px 6px"></label></div>' +
          '<div class="skillitem"><span><b>Tira</b> <small>(+урон от % здоровья)</small></span><label style="margin:0;width:110px">Ур. <input type="number" id="fairyLvlTira" min="1" max="20" value="1" class="autoselect" style="width:70px;margin:0;padding:4px 6px"></label></div>' +
          '<label class="checkinline"><input type="checkbox" id="fairyIncludeNone" checked> Также проверить вариант «Без феи»</label>' +
          '<div class="actions"><button type="button" id="runFairyOptBtn">Сравнить фей на текущем билде</button></div>';
        $('skillsPoolBox').insertAdjacentElement('afterend', fbox);
      }
      if (!$('ocrBar') && $('itemFields')) {
        const bar = document.createElement('div');
        bar.id = 'ocrBar';
        bar.className = 'ocrbar';
        bar.innerHTML =
          '<button type="button" id="ocrItemBtn" class="secondary mini">📷 Заполнить со скриншота</button>' +
          '<input type="file" id="ocrItemFile" accept="image/*" hidden>' +
          '<small id="ocrStatus">Обведи карточку вещи и нажми кнопку или Ctrl+V</small>';
        $('itemFields').insertAdjacentElement('beforebegin', bar);
      }
      if (!$('longTermWarn') && $('reason')) {
        const w = document.createElement('div');
        w.id = 'longTermWarn';
        w.className = 'lt-warn';
        w.hidden = true;
        $('reason').insertAdjacentElement('afterend', w);
      }
      ['f_c1', 'f_c2', 'f_ham', 'f_skl', 'f_egg', 'f_pot'].forEach(fid => {
        const el = $(fid);
        if (el) {
          el.setAttribute('autocapitalize', 'off');
          el.setAttribute('spellcheck', 'false');
        }
      });
    }

    function resetWorkers() {
      if (workerPool) {
        workerPool.workers.forEach(w => { try { w.terminate(); } catch {} });
        workerPool = null;
      }
    }

    async function getWorkerPool() {
      if (workersDisabled || typeof Worker === 'undefined') return null;
      if (workerPool) return workerPool;
      try {
        const count = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
        const workers = [];
        await new Promise((resolve, reject) => {
          let ready = 0;
          const timer = setTimeout(() => reject(new Error('worker timeout')), 5000);
          for (let i = 0; i < count; i++) {
            const w = new Worker('./worker.js');
            w.onerror = err => { clearTimeout(timer); reject(err); };
            w.onmessage = e => {
              if (e.data?.cmd === 'ready') {
                ready++;
                if (ready === count) { clearTimeout(timer); resolve(); }
              }
            };
            w.postMessage({ cmd: 'init', libs });
            workers.push(w);
          }
        });
        workerPool = { workers };
        return workerPool;
      } catch {
        resetWorkers();
        workersDisabled = true;
        return null;
      }
    }

    async function runWorkerTasks(tasks, syncFallback, onProgress) {
      const pool = await getWorkerPool();
      const results = new Array(tasks.length);
      if (pool && tasks.length) {
        try {
          await new Promise((resolve, reject) => {
            let next = 0, done = 0;
            const dispatch = w => {
              if (next >= tasks.length) return;
              const id = next++;
              w.postMessage({ ...tasks[id], id });
            };
            pool.workers.forEach(w => {
              w.onerror = err => reject(err);
              w.onmessage = e => {
                if (e.data?.cmd !== 'taskDone') return;
                results[e.data.id] = e.data.res;
                done++;
                if (onProgress) onProgress(done, tasks.length, pool.workers.length);
                if (done === tasks.length) resolve();
                else dispatch(w);
              };
              dispatch(w);
            });
          });
          return results;
        } catch {
          resetWorkers();
          workersDisabled = true;
        }
      }
      for (let i = 0; i < tasks.length; i++) {
        if (results[i] !== undefined) continue;
        results[i] = syncFallback(tasks[i]);
        if (onProgress) onProgress(i + 1, tasks.length, 1);
        await new Promise(ok => setTimeout(ok, 0));
      }
      return results;
    }

    function runFightSync(stats, p, f, from, to) {
      if (f.type === 'main') {
        return mainBattleWins(stats, p, f.tier - 1, f.stage - 1, f.diff || 0, libs, from, to) || { wins: 0, lostProgress: 0 };
      }
      const lvlIdx = (f.tier - 1) * 10 + (f.stage - 1);
      if (f.type === 'potion') {
        const pLib = libs.potionDungeonBattleLibrary || libs.zombieRushDungeonBattleLibrary || libs.zombieDungeonBattleLibrary;
        if (pLib) {
          const r = dungeonBattleWins(stats, p, 'potion', lvlIdx, libs, from, to);
          if (r) return r;
        }
        // Если отдельной таблицы зомби-натиска в базе нет, эмулируем отдельный этап по шкале кампании без дублирования данжа навыков
        const mainApprox = mainBattleWins(stats, p, Math.min(9, Math.max(0, f.tier - 1)), Math.min(19, Math.max(0, f.stage - 1)), f.diff || 0, libs, from, to);
        return mainApprox || { wins: 0, lostProgress: 0 };
      }
      return dungeonBattleWins(stats, p, f.type, lvlIdx, libs, from, to) || { wins: 0, lostProgress: 0 };
    }

    function checkEngineHealth() {
      const reasons = [];
      const unknownStats = Object.keys(libs.secondaryStatLibrary || {}).filter(k => !KNOWN_ENGINE_STATS.has(k));
      if (unknownStats.length) reasons.push(`новые сабстаты (${unknownStats.join(', ')})`);
      const fairyName = state.profile?.misc?.fairy?.name;
      if (fairyName && !['Lora', 'Mira', 'Tira'].includes(fairyName)) reasons.push(`новая фея (${fairyName})`);
      if (state.engineOutdatedReason) reasons.push(state.engineOutdatedReason);
      const banner = $('rebuildBanner');
      if (reasons.length) {
        banner.hidden = false;
        $('rebuildReason').textContent = 'Пересоздавай движок — обнаружены изменения механик: ' + reasons.join('; ') + '.';
      } else {
        banner.hidden = true;
      }
    }

    function availableAges() {
      const found = new Set();
      for (const k of Object.keys(libs.itemBalancingLibrary || {})) {
        const m = k.match(/'Age': (\d+)/);
        if (m) {
          const a = Number(m[1]);
          if (a >= 0 && a < 100) found.add(a);
        }
      }
      return [...found].sort((a, b) => a - b);
    }

    function availableSubstats() {
      const lib = libs.secondaryStatLibrary || {};
      const entries = [];
      for (const [k, label] of Object.entries(STAT_NAMES)) if (lib[k]) entries.push([k, label]);
      for (const k of Object.keys(lib)) if (!STAT_NAMES[k]) entries.push([k, k]);
      return entries;
    }

    function weaponModelsForAge(age) {
  const named = WEAPONS_RU[age];
  const age7 = {
    0: "Чёрный лук / Дальнее #1",
    1: "Квантовый луч / Дальнее #2",
    2: "Квантовый клинок #1",
    3: "Квантовый клинок #2",
    4: "Квантовое орудие / Дальнее #5",
    5: "Квантовый клинок #3"
  };
  const out = [];
  for (let idx = 0; idx < 20; idx++) {
    const key = "{'Age': " + age + ", 'Type': 'Weapon', 'Idx': " + idx + "}";
    const row = libs.weaponLibrary?.[key];
    if (!row && !(named && idx < named.length) && !(age === 7 && age7[idx])) continue;
    const isRanged = typeof row?.IsRanged === "boolean" ? row.IsRanged : (row?.AttackRange || 0) >= 1;
    const styleTxt = isRanged ? "Дальнее" : "Ближнее";
    const rng = typeof row?.AttackRange === "number" ? " · дист. " + fmt(row.AttackRange, 1) : "";
    const proj = typeof row?.ProjectileId === "number" && row.ProjectileId >= 0 ? " · снаряд " + row.ProjectileId : "";
    const wind = typeof row?.WindupTime === "number" ? " · замах " + fmt(row.WindupTime, 2) + "с" : "";
    const baseName = named?.[idx] || (age === 7 ? age7[idx] : "Модель #" + (idx + 1));
    out.push([idx, baseName + " (" + styleTxt + rng + proj + wind + ")"]);
  }
  return out.length ? out : [[0, "Модель #1"]];
}

    function validItemIdx(slot, age, preferredIdx) {
      const type = SLOT_TO_JSON[slot] || slot;
      const lib = libs.itemBalancingLibrary || {};
      if (preferredIdx !== undefined && lib[`{'Age': ${age}, 'Type': '${type}', 'Idx': ${preferredIdx}}`]) return preferredIdx;
      for (let i = 0; i < 20; i++) if (lib[`{'Age': ${age}, 'Type': '${type}', 'Idx': ${i}}`]) return i;
      return 0;
    }

    function availableRarities(upgradeLib) {
      const keys = Object.keys(upgradeLib || {});
      const ordered = RARITIES.filter(r => keys.includes(r));
      for (const k of keys) if (!ordered.includes(k)) ordered.push(k);
      return ordered.length ? ordered : ['Common', 'Rare', 'Epic', 'Legendary', 'Ultimate', 'Mythic'];
    }

    function mountRowsForRarity(rarity) {
      const out = [];
      for (const [k, v] of Object.entries(libs.mountLibrary || {})) {
        const m = k.match(/'Rarity': '([^']+)', 'Id': (\d+)/);
        if (m && m[1] === rarity) {
          const rad = typeof v.ColliderRadius === 'number' ? Math.round(v.ColliderRadius * 100) / 100 : null;
          const off = `${Math.round((v.UnitOffset?.X || 0) * 100)},${Math.round((v.UnitOffset?.Y || 0) * 100)}`;
          out.push({ id: Number(m[2]), rad, off });
        }
      }
      out.sort((a, b) => a.id - b.id);
      return out.length ? out : [{ id: 0, rad: 0.6, off: '0,0' }];
    }

    function mountModelsForRarity(rarity) {
      return mountRowsForRarity(rarity).map(r => [
        r.id,
        `${mountDisplayName(rarity, r.id)}${r.rad ? ' · радиус ' + fmt(r.rad, 2) : ''}`
      ]);
    }

    function petModelsForRarity(rarity) {
      const out = [];
      for (const [k, v] of Object.entries(libs.petLibrary || {})) {
        const m = k.match(/'Rarity': '([^']+)', 'Id': (\d+)/);
        if (m && m[1] === rarity) {
          const pid = Number(m[2]);
          out.push([pid, petDisplayLabel(rarity, pid, v.Type)]);
        }
      }
      out.sort((a, b) => a[0] - b[0]);
      return out.length ? out : [[0, petDisplayLabel(rarity, 0, '')]];
    }

    function maxLevelInUpgrade(upgradeLib, rarity) {
      const list = upgradeLib?.[rarity]?.LevelInfo;
      if (!Array.isArray(list) || !list.length) return 100;
      return Math.max(99, Math.max(...list.map(x => Number(x.Level) || 0)) + 1);
    }

    function formatItemSubs(item) {
      return (item?.secondaryStats || [])
        .map(s => (STAT_NAMES[s.statId] || s.statId) + ' ' + fmt(s.value, 2) + '%')
        .join(' + ') || 'без сабстатов';
    }

    function petShortLabel(pet, idxLabel) {
      const rName = RARITY_RU[pet.rarity] || pet.rarity;
      const pid = Number(pet.id) || 0;
      const mLabel = petModelsForRarity(pet.rarity).find(([i]) => i === pid)?.[1] || petDisplayLabel(pet.rarity, pid, '');
      return `${idxLabel ? idxLabel + ' · ' : ''}${rName} · ${mLabel} · ур. ${pet.level} · ${formatItemSubs(pet)}`;
    }

    function mountShortLabel(m, idxLabel) {
      const rName = RARITY_RU[m.rarity] || m.rarity;
      const mid = Number(m.id) || 0;
      const mName = mountDisplayName(m.rarity, mid);
      return `${idxLabel ? idxLabel + ' · ' : ''}${rName} · ${mName} · ур. ${m.level} · ${formatItemSubs(m)}`;
    }

    function fightLabel(f) {
      const d = f.type === 'main' && f.diff > 0 ? ` (${DIFF_SHORT[f.diff] || ('Сл.' + f.diff)})` : '';
      const short = { c1: 'Кампания', c2: 'Кампания', ham: 'Вор молотов', skl: 'Навыки', egg: 'Яйца', pot: 'Зомби-натиск' }[f.key] || f.title;
      return `${short} ${f.tier}‑${f.stage}${d}`;
    }

    function options(id, entries) {
      if (!$(id)) return;
      $(id).replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
    }

    function persistState(opts = {}) {
      const dirty = opts.dirty !== false;
      const now = Date.now();
      state.updatedAt = now;
      if (dirty) state.profileUpdatedAt = now;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
      refreshHeader();
      renderHistory();
      renderAnalyticsStatic();
      if (window.ForgeProfileEditor?.refresh) {
        withScrollLock(() => window.ForgeProfileEditor.refresh({ dirty }));
      }
    }

    function pushHistoryEntry(entry) {
      state.historyLog = [
        { time: fmtTime(Date.now()), ...entry },
        ...(state.historyLog || [])
      ].slice(0, 15);
      persistState({ dirty: false });
    }

    function refreshHeader() {
      const pName = state.profile.name || 'Профиль';
      $('metaLine').textContent = `Профиль: ${pName} · Кампания: ${fightLabel(state.fights[0])}, ${fightLabel(state.fights[1])} · База: ${state.libsVersion}`;
      $('dbVersion').textContent = state.libsVersion;
    }

    function refreshDropdowns() {
      const curSlot = $('slot').value || 'Weapon';
      const curStat1 = $('stat').value;
      const curStat2 = $('stat2').value;
      options('slot', Object.entries(SLOTS));
      options('age', availableAges().map(a => [a, AGE_NAMES[a] || ('Эпоха ' + (a + 1))]));
      const mountRars = availableRarities(libs.mountUpgradeLibrary).map(r => [r, RARITY_RU[r] || r]);
      const petRars = availableRarities(libs.petUpgradeLibrary).map(r => [r, RARITY_RU[r] || r]);
      options('mountRarity', mountRars);
      options('dropMountRarity', mountRars);
      if (mountRars.some(x => x[0] === 'Rare')) $('dropMountRarity').value = 'Rare';
      options('dropMountModel', mountModelsForRarity($('dropMountRarity').value));
      options('dropPetRarity', petRars);
      if (petRars.some(x => x[0] === 'Epic')) $('dropPetRarity').value = 'Epic';
      options('dropPetModel', petModelsForRarity($('dropPetRarity').value));
      const subs = availableSubstats();
      options('dropPetStat1', [...subs, ['', 'Без сабстата']]);
      options('dropPetStat2', [['', 'Нет'], ...subs]);
      options('dropMountStat1', [...subs, ['', 'Без сабстата']]);
      options('dropMountStat2', [['', 'Нет'], ...subs]);
      options('stat', subs);
      options('stat2', [['', 'Нет (1 сабстат)'], ...subs]);
      if ([...$('slot').options].some(o => o.value === curSlot)) $('slot').value = curSlot;
      if (curStat1 && [...$('stat').options].some(o => o.value === curStat1)) $('stat').value = curStat1;
      if (curStat2 && [...$('stat2').options].some(o => o.value === curStat2)) $('stat2').value = curStat2;
      $('dropPetRoll1box').hidden = !$('dropPetStat1').value;
      $('dropPetRoll2box').hidden = !$('dropPetStat2').value;
      if ($('dropMountRoll1box')) $('dropMountRoll1box').hidden = !$('dropMountStat1').value;
      if ($('dropMountRoll2box')) $('dropMountRoll2box').hidden = !$('dropMountStat2').value;
      $('clearStat2Btn').hidden = !$('stat2').value;
      if ($('priorityMode')) $('priorityMode').value = state.priorityMode || 'campaign';
    }

    function updateModels() {
      const kind = $('kind').value;
      if (kind === 'item') {
        const slot = $('slot').value;
        const age = Number($('age').value);
        $('modelbox').hidden = slot !== 'Weapon';
        if (slot === 'Weapon') options('model', weaponModelsForAge(age));
      } else if (kind === 'mount') {
        const rarity = $('mountRarity').value;
        const rows = mountRowsForRarity(rarity);
        const allSame = rows.every(r => r.rad === rows[0].rad && r.off === rows[0].off);
        options('mountModel', rows.map(r => [r.id, `${mountDisplayName(rarity, r.id)}${r.rad ? ' · радиус ' + fmt(r.rad, 2) : ''}`]));
        $('mountModelBox').hidden = allSame;
        $('mountUniformNote').hidden = !allSame;
        if (allSame && rows[0].rad) {
          const names = rows.map(r => mountDisplayName(rarity, r.id)).join(' / ');
          $('mountUniformNote').textContent = `${names}: одинаковые хитбокс и статы (радиус ${fmt(rows[0].rad, 2)}) — модель выбирать не нужно.`;
        }
      }
    }

    function renderActivePetsBox() {
      const active = state.profile.pets?.active || [];
      $('activePetsList').innerHTML = active.length
        ? active.map((p, i) => `<div class="petrow"><span><b>Слот #${i + 1}:</b> ${escHtml(petShortLabel(p))}</span></div>`).join('')
        : '<div class="petrow"><small>Активные питомцы не заданы.</small></div>';
    }

    function renderDroppedPetsBox() {
      const list = state.droppedPets || [];
      if (!list.length) {
        $('droppedPetsList').innerHTML = '<div class="petrow"><small>Скамейка пуста. Добавь выпавших питомцев — список сохраняется автоматически.</small></div>';
        return;
      }
      $('droppedPetsList').innerHTML = list.map((p, i) =>
        `<div class="petrow"><span><b>Выпал #${i + 1}:</b> ${escHtml(petShortLabel(p))}</span><button type="button" class="secondary mini delpet" data-i="${i}">Удалить</button></div>`
      ).join('');
      $('droppedPetsList').querySelectorAll('.delpet').forEach(btn => {
        btn.onclick = () => {
          state.droppedPets.splice(Number(btn.dataset.i), 1);
          persistState({ dirty: true });
          renderDroppedPetsBox();
          syncFormToTarget();
          hide();
        };
      });
    }

    function renderActiveMountBox() {
      const box = $('activeMountBox');
      if (!box) return;
      const m = state.profile.mount?.active;
      box.innerHTML = m
        ? `<div class="petrow"><span><b>Надет сейчас:</b> ${escHtml(mountShortLabel(m))}</span></div>`
        : '<div class="petrow"><small>Активный маунт не задан.</small></div>';
    }

    function renderDroppedMountsBox() {
      const box = $('droppedMountsList');
      if (!box) return;
      const list = state.droppedMounts || [];
      if (!list.length) {
        box.innerHTML = '<div class="petrow"><small>Скамейка пуста. Добавь выпавших маунтов — список сохраняется автоматически.</small></div>';
        return;
      }
      box.innerHTML = list.map((m, i) =>
        `<div class="petrow"><span><b>Выпал #${i + 1}:</b> ${escHtml(mountShortLabel(m))}</span><button type="button" class="secondary mini delmount" data-i="${i}">Удалить</button></div>`
      ).join('');
      box.querySelectorAll('.delmount').forEach(btn => {
        btn.onclick = () => {
          state.droppedMounts.splice(Number(btn.dataset.i), 1);
          persistState({ dirty: true });
          renderDroppedMountsBox();
          syncFormToTarget();
          hide();
        };
      });
    }

    function renderFairyPoolBox() {
      const box = $('fairyPoolBox');
      if (!box) return;
      const cur = state.profile.misc?.fairy;
      const curLvl = Math.max(1, Math.min(20, Number(cur?.level) || 1));
      $('activeFairySummary').textContent = 'Сейчас: ' + (cur?.name ? `${cur.name} ур. ${curLvl} (${FAIRY_INFO[cur.name] || ''})` : 'Без феи');
      ['Lora', 'Mira', 'Tira'].forEach(fn => {
        const inp = $('fairyLvl' + fn);
        if (inp && !inp.dataset.touched) inp.value = String(curLvl);
      });
    }

    function renderSkillsPoolBox() {
      const equipped = state.profile.skills?.equipped || [];
      const passives = state.profile.skills?.passives || {};
      const skillMap = new Map();
      for (const [id, lvl] of Object.entries(passives)) {
        if (lvl > 0 && libs.skillLibrary?.[id]) skillMap.set(id, Number(lvl));
      }
      for (const sk of equipped) {
        if (sk?.id && libs.skillLibrary?.[sk.id]) skillMap.set(sk.id, Number(sk.level) || skillMap.get(sk.id) || 1);
      }
      const eqSet = new Set(equipped.map(x => x.id));
      const sortedIds = [...skillMap.keys()].sort((a, b) => (Number(eqSet.has(b)) - Number(eqSet.has(a))) || a.localeCompare(b));

      $('activeSkillsSummary').textContent =
        'Сейчас: ' + (equipped.map(s => `${SKILL_NAMES[s.id] || s.id} ур.${s.level}`).join(' · ') || 'нет') +
        ' | Фея: ' + (state.profile.misc?.fairy?.name ? `${state.profile.misc.fairy.name} ур.${state.profile.misc.fairy.level || 1}` : 'нет');

      $('skillsCheckList').innerHTML = sortedIds.map(id => {
        const lvl = skillMap.get(id);
        const mark = eqSet.has(id) ? ' <small>(надет)</small>' : '';
        return `<div class="skillitem">
          <label class="checkinline" style="margin:0"><input type="checkbox" class="sk-pick" data-id="${escHtml(id)}" checked> ${escHtml(SKILL_NAMES[id] || id)}${mark}</label>
          <input type="number" class="sk-lvl" data-id="${escHtml(id)}" min="1" max="200" value="${lvl}" style="width:74px;margin:0;padding:4px 6px">
        </div>`;
      }).join('');

      const otherSkills = Object.keys(libs.skillLibrary || {}).filter(id => !skillMap.has(id));
      options('addExtraSkillSelect', [['', '+ Добавить другой навык из базы...'], ...otherSkills.map(id => [id, SKILL_NAMES[id] || id])]);
      $('fairyTestLevel').value = String(state.profile.misc?.fairy?.level || 1);
    }

    function syncFormToTarget() {
      const kind = $('kind').value;
      const isPoolMode = kind === 'pets' || kind === 'skills' || kind === 'mounts' || kind === 'fairy';
      $('itemFields').hidden = kind !== 'item';
      if ($('ocrBar')) $('ocrBar').hidden = kind !== 'item';
      $('mountFields').hidden = kind !== 'mount';
      $('mountOpts').hidden = kind !== 'mount';
      $('singleStatFields').hidden = isPoolMode;
      $('petsPoolBox').hidden = kind !== 'pets';
      if ($('mountsPoolBox')) $('mountsPoolBox').hidden = kind !== 'mounts';
      $('skillsPoolBox').hidden = kind !== 'skills';
      if ($('fairyPoolBox')) $('fairyPoolBox').hidden = kind !== 'fairy';
      $('submit').hidden = isPoolMode;

      if (kind === 'item') {
        const slot = $('slot').value;
        const item = state.profile.items[slot];
        if (!item) { $('current').textContent = 'Слот пуст'; return; }
        if ([...$('age').options].some(o => Number(o.value) === item.age)) $('age').value = String(item.age);
        updateModels();
        if (slot === 'Weapon' && [...$('model').options].some(o => Number(o.value) === item.idx)) $('model').value = String(item.idx);
        const ageLabel = AGE_NAMES[item.age] || ('Эпоха ' + (item.age + 1));
        let extra = '';
        if (slot === 'Weapon') {
          const m = weaponModelsForAge(item.age).find(([i]) => i === item.idx);
          if (m) extra = ' · ' + m[1];
        }
        const st = calculateStats(state.profile, libs);
        const maxLvl = Math.max(99, Math.round(st.maxItemLevels?.[slot] || 99));
        $('level').max = String(maxLvl);
        $('current').textContent = `Надето · ${ageLabel}${extra} · ур. ${item.level} (макс. ${maxLvl}) · ${formatItemSubs(item)}`;
      } else if (kind === 'mount') {
        const m = state.profile.mount?.active;
        if (!m) {
          $('current').textContent = 'Маунт не надет';
          updateModels();
          return;
        }
        if ([...$('mountRarity').options].some(o => o.value === m.rarity)) $('mountRarity').value = m.rarity;
        updateModels();
        if ([...$('mountModel').options].some(o => Number(o.value) === m.id)) $('mountModel').value = String(m.id);
        const maxLvl = maxLevelInUpgrade(libs.mountUpgradeLibrary, $('mountRarity').value);
        $('level').max = String(maxLvl);
        const mName = mountDisplayName(m.rarity, Number(m.id) || 0);
        $('current').textContent = `Надет маунт · ${RARITY_RU[m.rarity] || m.rarity} · ${mName} · ур. ${m.level} (макс. ${maxLvl}) · ${formatItemSubs(m)}`;
      } else if (kind === 'mounts') {
        const m = state.profile.mount?.active;
        if ($('dropMountLevel')) {
          $('dropMountLevel').max = String(maxLevelInUpgrade(libs.mountUpgradeLibrary, $('dropMountRarity').value));
          if (!$('dropMountLevel').value) $('dropMountLevel').value = '1';
        }
        renderActiveMountBox();
        renderDroppedMountsBox();
        const curTxt = m ? `${mountDisplayName(m.rarity, Number(m.id) || 0)} ур.${m.level}` : 'не надет';
        $('current').textContent = `Текущий маунт (${curTxt}) · на скамейке: ${(state.droppedMounts || []).length}`;
      } else if (kind === 'pets') {
        const active = state.profile.pets?.active || [];
        const maxLvl = maxLevelInUpgrade(libs.petUpgradeLibrary, $('dropPetRarity').value);
        $('dropPetLevel').max = String(maxLvl);
        if (!$('dropPetLevel').value) $('dropPetLevel').value = '1';
        renderActivePetsBox();
        renderDroppedPetsBox();
        const summary = active.length
          ? active.map((p, i) => `#${i + 1}: ${PET_NAMES_RU[p.rarity]?.[Number(p.id) || 0] || (RARITY_RU[p.rarity] || p.rarity)} ур.${p.level}`).join(' · ')
          : 'нет активных';
        $('current').textContent = `Текущая тройка (${summary}) · на скамейке: ${(state.droppedPets || []).length}`;
      } else if (kind === 'skills') {
        renderSkillsPoolBox();
        $('current').textContent = 'Отметь навыки и уровни, которые хочешь сравнить с текущей тройкой.';
      } else if (kind === 'fairy') {
        renderFairyPoolBox();
        $('current').textContent = 'Задай уровни фей Lora, Mira и Tira, чтобы сравнить их на текущем билде.';
      }
      $('undo').hidden = historyStack.length === 0;
    }

    function matchSubstatText(raw) {
      const s = String(raw || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
      if (!s) return '';
      if (s.includes('ближн')) return 'MeleeDamageMulti';
      if (s.includes('дальн') && s.includes('атак')) return 'AttackRange';
      if (s.includes('дальн')) return 'RangedDamageMulti';
      if (s.includes('навык')) {
        if (s.includes('леч') || s.includes('исцел')) return 'SkillHealthMulti';
        if (s.includes('перезаряд') || s.includes('сокращ')) return 'SkillCooldownMulti';
        return 'SkillDamageMulti';
      }
      if (s.includes('перезаряд')) return 'SkillCooldownMulti';
      if (s.includes('кажд') || s.includes('5-й') || s.includes('5й') || s.includes('5 ')) return 'NthAttackDamageMulti';
      if (s.includes('крит')) {
        if (s.includes('сниж') || s.includes('уменьш')) return 'CriticalDamageReduction';
        if (s.includes('шанс')) return 'CriticalChance';
        return 'CriticalMulti';
      }
      if (s.includes('двойн')) return 'DoubleDamageChance';
      if (s.includes('скорост')) {
        if (s.includes('движ') || s.includes('передвиж')) return 'MoveSpeed';
        return 'AttackSpeed';
      }
      if (s.includes('вампир')) return 'LifeSteal';
      if (s.includes('реген')) return 'HealthRegen';
      if (s.includes('блок')) return 'BlockChance';
      if (s.includes('отраж')) return 'ReflectChance';
      if (s.includes('здоров')) return 'HealthMulti';
      if (s.includes('урон')) return 'DamageMulti';
      return '';
    }

    function parseScreenshotItem(rawText) {
      const text = String(rawText || '').replace(/ё/gi, 'е').replace(/[|]/g, ' ');
      const low = text.toLowerCase();

      let age = null;
      const ageRules = [
        [/первобыт/, 0], [/средневек/, 1], [/ранн/, 2], [/новое\s*время/, 3],
        [/межзв/, 5], [/космос/, 4], [/мультивсел/, 6], [/квантов/, 7],
        [/подземн/, 8], [/божествен/, 9]
      ];
      for (const [re, a] of ageRules) {
        if (re.test(low)) { age = a; break; }
      }

      let slot = null;
      let weaponIdx = null;
      const weaponKeys = [
        [4, 0, /бластер/], [4, 1, /робо[-\s]?меч/], [4, 2, /сабл/], [4, 3, /космическ\w*\s+оруж/], [4, 4, /космическ\w*\s+пистол/],
        [5, 0, /двойн\w*\s+сабл/], [5, 1, /ионн/], [5, 2, /изобар|резак/], [5, 3, /свет\s+и\s+щит/], [5, 4, /плазм|винтовк/], [5, 5, /лучев/],
        [6, 0, /проецир/], [6, 1, /копь/], [6, 2, /трезуб/], [6, 3, /виртуальн\w*\s+лук/], [6, 4, /виртуальн\w*\s+пистол/], [6, 5, /виртуальн\w*\s+меч/]
      ];
      for (const [wAge, wIdx, re] of weaponKeys) {
        if (re.test(low)) {
          slot = 'Weapon';
          if (age === null) age = wAge;
          if (age === wAge) weaponIdx = wIdx;
          break;
        }
      }
      if (!slot) {
        if (/ножн|робо[-\s]?ног|сапог|ботин|обув|ускорител|понож/.test(low)) slot = 'Shoe';
        else if (/шлем|каск|шапк|маск|корон|капюш/.test(low)) slot = 'Helmet';
        else if (/брон|кирас|доспех|костюм|куртк|нагруд|панцир/.test(low)) slot = 'Body';
        else if (/перчат|рукавиц|краг|наруч/.test(low)) slot = 'Gloves';
        else if (/пояс|ремен/.test(low)) slot = 'Belt';
        else if (/ожерел|амулет|кулон|медальон/.test(low)) slot = 'Necklace';
        else if (/кольц|перстен/.test(low)) slot = 'Ring';
        else if (/\bмеч\b|\bлук\b/.test(low)) slot = 'Weapon';
      }

      let level = null;
      const lvlM = text.match(/(?:Ур|Yp|Lv|L\.?\s*v\.?|уровень)\.?\s*[:\-]?\s*(\d{1,3})/i);
      if (lvlM) {
        const n = Number(lvlM[1]);
        if (n >= 1 && n <= 200) level = n;
      }

      const subs = [];
      const addSub = (statId, rawVal) => {
        if (!statId || !libs.secondaryStatLibrary?.[statId]) return;
        const val = Number(String(rawVal).replace(',', '.'));
        const maxVal = Math.round((libs.secondaryStatLibrary[statId].UpperRange || 1) * 10000) / 100;
        if (Number.isFinite(val) && val > 0 && val <= maxVal && subs.length < 2) {
          if (!subs.some(x => x.statId === statId && Math.abs(x.value - val) < 1e-6)) {
            subs.push({ statId, value: val });
          }
        }
      };

      const pctFirstRe = /([+-]?\s*\d+(?:[.,]\d+)?)\s*%?\s*([^\n\r+▲▼△▽]{3,36})/g;
      let m;
      while ((m = pctFirstRe.exec(text)) !== null) {
        const rawNum = m[1].replace(/\s+/g, '');
        if (!rawNum) continue;
        const matched = matchSubstatText(m[2]);
        if (matched) addSub(matched, rawNum);
      }
      if (subs.length < 2) {
        const labelFirstRe = /([А-Яа-яЁёA-Za-z0-9.\s-]{4,32})\s*[:+]?\s*(\d+(?:[.,]\d+)?)\s*%?/g;
        while ((m = labelFirstRe.exec(text)) !== null) {
          const matched = matchSubstatText(m[1]);
          if (matched) addSub(matched, m[2]);
        }
      }

      return { age, slot, weaponIdx, level, subs, rawText: text.replace(/\s+/g, ' ').trim().slice(0, 90) };
    }

    async function loadTesseract() {
      if (window.Tesseract) return window.Tesseract;
      if (!tesseractPromise) {
        tesseractPromise = new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
          s.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract не загрузился'));
          s.onerror = () => reject(new Error('Нет доступа к CDN для OCR'));
          document.head.appendChild(s);
        });
      }
      return tesseractPromise;
    }

    function imageToPreprocessedCanvas(img, mode) {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      let sx = 0, sy = 0, sw = w, sh = h;
      if (mode === 'crop') {
        sx = Math.round(w * 0.05);
        sy = Math.round(h * 0.45);
        sw = Math.round(w * 0.90);
        sh = Math.round(h * 0.42);
      }
      const scale = Math.max(2, Math.min(3.5, 1600 / Math.max(1, sw)));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * scale));
      c.height = Math.max(1, Math.round(sh * scale));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);

      const id = ctx.getImageData(0, 0, c.width, c.height);
      const d = id.data;
      const invert = mode === 'invert';
      for (let i = 0; i < d.length; i += 4) {
        let lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (invert) lum = 255 - lum;
        // Мягкий контраст без грубого отсечения тонких цифр
        const v = lum > 135 ? Math.min(255, (lum - 135) * 2.3 + 120) : Math.max(0, lum * 0.45);
        d[i] = d[i + 1] = d[i + 2] = v;
      }
      ctx.putImageData(id, 0, 0);
      return c;
    }

    async function handleScreenshotFile(file) {
      if (!file || !file.type.startsWith('image/')) return;
      const statusEl = $('ocrStatus');
      const btn = $('ocrItemBtn');
      if (btn) btn.disabled = true;
      if (statusEl) {
        statusEl.className = 'neu';
        statusEl.textContent = 'Читаю скриншот через OCR...';
      }
      try {
        const [Tesseract, img] = await Promise.all([
          loadTesseract(),
          new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const im = new Image();
            im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
            im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось открыть картинку')); };
            im.src = url;
          })
        ]);

        const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
        const isTallPhoneShot = ratio > 1.45;
        let parsed = { age: null, slot: null, weaponIdx: null, level: null, subs: [], rawText: '' };

        const passes = isTallPhoneShot ? ['crop', 'invert', 'full'] : ['full', 'invert'];
        for (const pMode of passes) {
          const c = imageToPreprocessedCanvas(img, pMode);
          const r = await Tesseract.recognize(c, 'rus+eng');
          const cur = parseScreenshotItem(r?.data?.text || '');
          const mergedSubs = [...parsed.subs];
          for (const s of cur.subs) {
            if (mergedSubs.length < 2 && !mergedSubs.some(x => x.statId === s.statId && Math.abs(x.value - s.value) < 1e-6)) {
              mergedSubs.push(s);
            }
          }
          parsed = {
            age: parsed.age ?? cur.age,
            slot: parsed.slot ?? cur.slot,
            weaponIdx: parsed.weaponIdx ?? cur.weaponIdx,
            level: parsed.level ?? cur.level,
            subs: mergedSubs,
            rawText: cur.rawText || parsed.rawText
          };
          if (parsed.level && parsed.subs.length >= 2 && parsed.slot) break;
        }

        if ($('kind').value !== 'item') {
          $('kind').value = 'item';
          syncFormToTarget();
        }
        if (parsed.slot && [...$('slot').options].some(o => o.value === parsed.slot)) {
          $('slot').value = parsed.slot;
          syncFormToTarget();
        }
        if (parsed.age !== null && [...$('age').options].some(o => Number(o.value) === parsed.age)) {
          $('age').value = String(parsed.age);
          updateModels();
        }
        if ($('slot').value === 'Weapon' && parsed.weaponIdx !== null && [...$('model').options].some(o => Number(o.value) === parsed.weaponIdx)) {
          $('model').value = String(parsed.weaponIdx);
        }
        if (parsed.level !== null) $('level').value = String(parsed.level);
        if (parsed.subs[0]) {
          $('stat').value = parsed.subs[0].statId;
          $('roll').value = String(parsed.subs[0].value);
        }
        if (parsed.subs[1]) {
          $('stat2').value = parsed.subs[1].statId;
          $('roll2').value = String(parsed.subs[1].value);
          $('roll2box').hidden = false;
          $('clearStat2Btn').hidden = false;
        } else {
          $('stat2').value = '';
          $('roll2box').hidden = true;
          $('clearStat2Btn').hidden = true;
        }

        const parts = [
          SLOTS[$('slot').value],
          AGE_NAMES[Number($('age').value)] || '',
          parsed.level ? `ур. ${parsed.level}` : 'уровень?',
          parsed.subs.length ? parsed.subs.map(s => `${STAT_NAMES[s.statId] || s.statId} ${s.value}%`).join(' + ') : 'сабстат?'
        ].filter(Boolean);

        if (parsed.level && parsed.subs.length) {
          if (statusEl) {
            statusEl.className = 'pos';
            statusEl.textContent = `✓ ${parts.join(' · ')}`;
          }
          $('form').requestSubmit();
        } else {
          if (statusEl) {
            statusEl.className = 'neg';
            statusEl.textContent = `Частично: ${parts.join(' · ')} (OCR: «${parsed.rawText}») — проверь поля и нажми «Проверить».`;
          }
        }
      } catch (err) {
        if (statusEl) {
          statusEl.className = 'neg';
          statusEl.textContent = 'Ошибка OCR: ' + err.message;
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function pairedStats(arr, minDelta = 0) {
      const n = arr.length;
      const mean = arr.reduce((a, b) => a + b, 0) / n;
      const variance = arr.reduce((s, x) => s + (x - mean) ** 2, 0) / (n * (n - 1));
      const se = Math.sqrt(variance);
      const band = 2.1315 * se;
      const eps = 1e-10;
      const thr = Math.max(band + eps, minDelta);
      return { mean, se, band, up: mean > thr, down: mean < -thr };
    }

    function sameOrBetterSubstats(oldList, newList) {
      const mapOf = list => {
        const m = new Map();
        for (const s of (list || [])) m.set(s.statId, (m.get(s.statId) || 0) + s.value);
        return m;
      };
      const a = mapOf(oldList), b = mapOf(newList);
      let strictlyBetter = false;
      for (const [k, v] of a) {
        const nv = b.get(k) || 0;
        if (nv + 1e-9 < v) return { ok: false, strictlyBetter: false };
        if (nv > v + 1e-9) strictlyBetter = true;
      }
      for (const [k, v] of b) if (!a.has(k) && v > 1e-9) strictlyBetter = true;
      return { ok: true, strictlyBetter };
    }

    function checkLongTermRisk(oldItem, newItem) {
      if (!oldItem || !newItem) return '';
      if (!(newItem.age > oldItem.age && newItem.level <= 45 && (oldItem.level - newItem.level) >= 15)) return '';
      const sumMap = list => {
        const m = new Map();
        for (const s of (list || [])) m.set(s.statId, (m.get(s.statId) || 0) + Number(s.value || 0));
        return m;
      };
      const oldM = sumMap(oldItem.secondaryStats);
      const newM = sumMap(newItem.secondaryStats);
      const lost = [];
      for (const [k, v] of oldM) {
        if (!SCALING_STATS.has(k)) continue;
        const maxPct = (libs.secondaryStatLibrary?.[k]?.UpperRange || 0.2) * 100;
        const nv = newM.get(k) || 0;
        if (v >= maxPct * 0.45 && nv < v * 0.5) {
          lost.push(`+${fmt(v, 1)}% «${STAT_NAMES[k] || k}»`);
        }
      }
      if (!lost.length) return '';
      return `Новая вещь выигрывает сейчас за счёт базы следующей эпохи при низком уровне (ур. ${newItem.level} против ур. ${oldItem.level}), но ты отдаёшь сильный масштабируемый сабстат (${lost.join(', ')}). Когда выпадут вещи новой эпохи высокого уровня, старый ролл раскрылся бы лучше — надевай, только если нужен толчок прямо сейчас и новая эпоха уже падает стабильно.`;
    }

    async function runPairedBlocks(before, after, p, q, activeFights, nBlocks, blockSize, onStep) {
      const tasks = Array.from({ length: nBlocks }, (_, block) => ({
        cmd: 'block', block, blockSize, before, after, p, q, fights: activeFights
      }));
      return runWorkerTasks(
        tasks,
        t => {
          const first = 1 + t.blockSize * t.block, last = first + t.blockSize - 1;
          return t.fights.map(f => {
            const a = runFightSync(t.before, t.p, f, first, last);
            const b = runFightSync(t.after, t.q, f, first, last);
            return { wa: a.wins, pa: a.wins + a.lostProgress, wb: b.wins, pb: b.wins + b.lostProgress };
          });
        },
        (done, total, threads) => { if (onStep) onStep(done, threads); }
      );
    }

    function summarizeMetrics(fightMetrics, nBlocks, totalRuns) {
      const c1 = fightMetrics[0], c2 = fightMetrics[1];
      const c1Max = c1.winsA === totalRuns && c1.winsB === totalRuns;
      const c2Max = c2.winsA === totalRuns && c2.winsB === totalRuns;
      const campMaxed = c1Max && c2Max;
      const primaryFight = c1Max ? c2 : c1;
      const c2ProgressOnly = c2.useProg && c2.winsA === 0 && c2.winsB === 0;
      const mixedCampScale = !c1Max && !c1.useProg && c2ProgressOnly;
      const w1 = c1Max ? 0 : ((c2Max || mixedCampScale) ? 1 : 0.65);
      const w2 = c1Max ? 1 : ((c2Max || mixedCampScale) ? 0 : 0.35);
      const campBlocks = Array.from({ length: nBlocks }, (_, b) =>
        w1 * (c1.useProg ? c1.progDiffs[b] : c1.winDiffs[b]) +
        w2 * (c2.useProg ? c2.progDiffs[b] : c2.winDiffs[b])
      );
      const camp = pairedStats(campBlocks, CAMP_MIN_DELTA);
      const primaryCamp = pairedStats(primaryFight.useProg ? primaryFight.progDiffs : primaryFight.winDiffs, CAMP_MIN_DELTA);
      const dItems = fightMetrics.filter(m => m.role === 'dungeon');
      const dActive = dItems.filter(m => !(m.winsA === totalRuns && m.winsB === totalRuns));
      const dPool = dActive.length ? dActive : dItems;
      const dBlocks = Array.from({ length: nBlocks }, (_, b) =>
        dPool.reduce((s, m) => s + (m.useProg ? m.progDiffs[b] : m.winDiffs[b]), 0) / (dPool.length || 1)
      );
      const dungeons = pairedStats(dBlocks, DUNG_MIN_DELTA);
      const dMaxed = dItems.length > 0 && dActive.length === 0;
      const worstDungeon = dPool.reduce((w, m) => (!w || m.active.mean < w.active.mean ? m : w), null);
      const balBlocks = Array.from({ length: nBlocks }, (_, b) => 0.5 * campBlocks[b] + 0.5 * dBlocks[b]);
      const balanced = pairedStats(balBlocks, BAL_MIN_DELTA);
      return { c1, c2, campMaxed, dMaxed, mixedCampScale, primaryFight, primaryCamp, camp, dungeons, worstDungeon, balanced };
    }

    function decideVerdict({ summary, direct, mode, before, after }) {
      const { c1, c2, campMaxed, dMaxed, mixedCampScale, primaryFight, primaryCamp, camp, dungeons, worstDungeon, balanced } = summary;
      const breakthrough = primaryFight.winsA === 0 && primaryFight.winsB >= 2;
      const lostBreakthrough = primaryFight.winsA >= 2 && primaryFight.winsB === 0;
      const primaryWorse = primaryCamp.down || lostBreakthrough;
      const primaryCleanWin = primaryCamp.up && !(primaryFight === c1 && c2.worse);
      const campDeltaStr = (camp.mean >= 0 ? '+' : '') + fmt(100 * camp.mean, 1) + ' п. п.';
      const dungDeltaStr = (dungeons.mean >= 0 ? '+' : '') + fmt(100 * dungeons.mean, 1) + ' п. п.';
      const balDeltaStr = (balanced.mean >= 0 ? '+' : '') + fmt(100 * balanced.mean, 1) + ' п. п.';

      const worstDrop = worstDungeon && worstDungeon.worse ? worstDungeon.active.mean : 0;
      const severeDungeonDrop = dungeons.down && (dungeons.mean <= DUNG_VETO_AVG || worstDrop <= DUNG_VETO_SINGLE);
      const worstNote = (worstDungeon && worstDungeon.worse && worstDungeon.active.mean <= DUNG_VETO_SINGLE)
        ? `, сильнее всего «${worstDungeon.label}»: ${fmt(100 * worstDungeon.active.mean, 1)} п. п.`
        : '';

      if (mode === 'dungeons') {
        if (dMaxed && campMaxed) {
          return direct
            ? { status: 'keep', title: 'Надеть', reason: 'И данжи, и кампания уже на 100%, но новый вариант строго сильнее текущего.' }
            : { status: 'warn', suggestAutoStages: true, title: 'Обнови этапы (100%)', reason: 'Все этапы уже проходятся на 100% — нажми «Найти новые этапы» или сдвинь этапы кнопками +1.' };
        }
        if (dungeons.up) {
          return { status: 'keep', title: 'Надеть', reason: `Приоритет данжей: подземелья уверенно выросли (${dungDeltaStr}).` + (camp.down ? ` Кампания: ${campDeltaStr}.` : '') };
        }
        if (dungeons.down) {
          return { status: 'sell', title: 'Продать', reason: `Приоритет данжей: подземелья просели (${dungDeltaStr}${worstNote}).` + (camp.up ? ' Прирост кампании не перекрывает просадку данжей.' : '') };
        }
        if (!campMaxed) {
          if (primaryWorse || camp.down) return { status: 'sell', title: 'Продать', reason: `В данжах разницы нет, но кампания просела (${campDeltaStr}).` };
          if (camp.up || primaryCleanWin || breakthrough) return { status: 'keep', title: 'Надеть', reason: `В данжах разницы нет, но кампания выросла (${campDeltaStr}).` };
          if (mixedCampScale && c2.better && !c1.worse && c1.active.mean >= -0.001) {
            return { status: 'keep', title: 'Надеть', reason: `В данжах и на «${c1.label}» без потерь, вырос прогресс по HP на «${c2.label}» (${c2.deltaText}).` };
          }
        }
        return direct
          ? { status: 'keep', title: 'Надеть', reason: 'Бои в пределах порога, но новый вариант напрямую улучшает текущий без потерь.' }
          : { status: 'sell', title: 'Продать', reason: 'Значимого прироста ни в данжах, ни в кампании нет.' };
      }

      if (mode === 'balanced') {
        if (campMaxed && dMaxed) {
          return direct
            ? { status: 'keep', title: 'Надеть', reason: 'Все этапы на 100%, но новый вариант строго сильнее текущего.' }
            : { status: 'warn', suggestAutoStages: true, title: 'Обнови этапы (100%)', reason: 'Все этапы уже на 100% — нажми «Найти новые этапы» и проверь снова.' };
        }
        if (balanced.up) {
          return { status: 'keep', title: 'Надеть', reason: `Режим 50/50: суммарный прирост ${balDeltaStr} (кампания ${campDeltaStr}, данжи ${dungDeltaStr}).` };
        }
        if (balanced.down) {
          return { status: 'sell', title: 'Продать', reason: `Режим 50/50: суммарная просадка ${balDeltaStr} (кампания ${campDeltaStr}, данжи ${dungDeltaStr}${worstNote}).` };
        }
        if (breakthrough && !dungeons.down) {
          return { status: 'keep', title: 'Надеть', reason: `Пробит 0% на «${primaryFight.label}» (${primaryFight.winsB}/512 побед) без просадки данжей.` };
        }
        if (lostBreakthrough && !dungeons.up) {
          return { status: 'sell', title: 'Продать', reason: `Теряется проход на «${primaryFight.label}» (${primaryFight.winsA}/512 → 0/512).` };
        }
        if (mixedCampScale && c2.better && !c1.worse && c1.active.mean >= -0.001 && !dungeons.down) {
          return { status: 'keep', title: 'Надеть', reason: `Баланс без потерь, вырос прогресс по HP на «${c2.label}» (${c2.deltaText}).` };
        }
        return direct
          ? { status: 'keep', title: 'Надеть', reason: 'Баланс 50/50 в пределах порога, но новый вариант напрямую лучше без потерь.' }
          : { status: 'sell', title: 'Продать', reason: `Режим 50/50: значимого перевеса нет (кампания ${campDeltaStr}, данжи ${dungDeltaStr}).` };
      }

      if (campMaxed) {
        if (direct) return { status: 'keep', title: 'Надеть', reason: 'Оба этапа кампании уже проходятся на 100%, но новый вариант строго сильнее текущего.' };
        return { status: 'warn', suggestAutoStages: true, title: 'Обнови этапы кампании (100%)', reason: 'Обе сборки уже выигрывают 100% на обоих этапах кампании — симуляция не видит разницы. Нажми «Найти новые этапы» ниже и проверь снова.' };
      }
      if (primaryWorse) {
        const why = lostBreakthrough ? `теряется проход (${primaryFight.winsA}/512 → 0/512)` : primaryFight.deltaText;
        return {
          status: 'sell', title: 'Продать',
          reason: `На этапе «${primaryFight.label}» новый вариант слабее (${why}).` + (dungeons.up ? ' Прирост в данжах не перекрывает просадку кампании.' : '')
        };
      }
      if (camp.up || primaryCleanWin) {
        const campGain = Math.max(camp.mean, primaryCamp.mean, 0);
        const collapseRatio = Math.abs(dungeons.mean) / Math.max(0.005, campGain);
        const pureZeroChip = primaryFight.useProg && primaryFight.winsB === 0;
        const dpsDrop = before && after && after.realTotalDps < before.realTotalDps * 0.995;
        const dpsRatio = (before && after && before.realTotalDps > 0) ? (after.realTotalDps / before.realTotalDps) : 1;
        const heavyDpsDrop = dpsRatio < 0.97;
        const mildDungDrop = (typeof worstDrop === 'number' && worstDrop <= -0.05) || (summary && summary.dungeons && summary.dungeons.mean < -0.005);
        const smallCampGain = !breakthrough && summary && summary.camp && summary.camp.mean < 0.05;
        if (smallCampGain && (heavyDpsDrop || (dpsDrop && mildDungDrop))) {
          const dpsPct = ((dpsRatio - 1) * 100).toFixed(1);
          if (heavyDpsDrop && mildDungDrop) {
            return {
              status: 'sell', title: 'Продать',
              reason: `Небольшой рост в кампании (${campDeltaStr}) не стоит падения DPS (${dpsPct}%) и просадки данжей (${dungDeltaStr}).`
            };
          }
          return {
            status: 'warn', suggestAutoStages: false, title: 'Спорно (падает DPS)',
            reason: `Небольшой рост в кампании (${campDeltaStr}) ценой падения DPS (${dpsPct}%). Надевай, только если уверен.`
          };
        }
        const severeDungDrop = typeof worstDrop === 'number' && worstDrop <= -0.10;
        if (dpsDrop && severeDungDrop) {
          const dungName = (typeof worstDungeon !== 'undefined' && worstDungeon) ? worstDungeon.label : 'данж';
          const dropStr = (100 * worstDrop).toFixed(1);
          if (!breakthrough) {
            return {
              status: 'sell', title: 'Продать',
              reason: `Рост в кампании (${campDeltaStr}) не стоит потерь: падает общий DPS и обваливается «${dungName}» (${dropStr} п. п.).`
            };
          }
          return {
            status: 'warn', suggestAutoStages: false, title: 'Спорно (DPS и данж)',
            reason: `Пробит 0% в кампании (${campDeltaStr}), но падает DPS и обваливается «${dungName}» (${dropStr} п. п.). Надевай, только если уверен.`
          };
        }
        if (!breakthrough && severeDungDrop && typeof camp !== 'undefined' && camp && camp.mean < 0.05) {
          const dungName = (typeof worstDungeon !== 'undefined' && worstDungeon) ? worstDungeon.label : 'данж';
          const dropStr = (100 * worstDrop).toFixed(1);
          return {
            status: 'warn', suggestAutoStages: false, title: 'Спорно (обвал данжа)',
            reason: `Небольшой рост в кампании (${campDeltaStr}) не перекрывает обвал «${dungName}» (${dropStr} п. п.). Надевай, только если уверен.`
          };
        }
        if (!breakthrough && pureZeroChip && (dungeons.down || dpsDrop)) {
          if (dungeons.down && dpsDrop) {
            return {
              status: 'sell', title: 'Продать',
              reason: `На «${primaryFight.label}» всё равно 0% побед (сдвиг только по HP врагов ${campDeltaStr}), при этом падают DPS и данжи (${dungDeltaStr}${worstNote}).`
            };
          }
          return {
            status: 'warn', suggestAutoStages: false, title: 'Спорно (0% → 0%)',
            reason: `На «${primaryFight.label}» сдвиг только по HP врагов (${campDeltaStr}, побед всё ещё 0%), но проседает ${dungeons.down ? 'фарм данжей (' + dungDeltaStr + ')' : 'общий DPS'}. Надевай, только если уверен.`
          };
        }
        if (!breakthrough && severeDungeonDrop && collapseRatio >= 3) {
          if (campGain < 0.015 || (pureZeroChip && collapseRatio >= 5)) {
            return {
              status: 'sell', title: 'Продать',
              reason: (pureZeroChip
                ? `Сдвиг только по HP врагов на 0% этапе (${campDeltaStr}) не окупает обвал подземелий (${dungDeltaStr}${worstNote}).`
                : `Небольшой плюс кампании (${campDeltaStr}) не окупает обвал подземелий (${dungDeltaStr}${worstNote}).`)
            };
          }
          if (campGain < 0.05 || pureZeroChip) {
            return {
              status: 'warn', suggestAutoStages: false, title: 'Спорно (обвал данжей)',
              reason: `Кампания растёт (${campDeltaStr}), но подземелья сильно проседают (${dungDeltaStr}${worstNote}). Надевай, только если готов пожертвовать фармом данжей ради кампании.`
            };
          }
        }
        const dungCaveat = severeDungeonDrop ? ` Осторожно: подземелья просели (${dungDeltaStr}${worstNote}).` : '';
        return {
          status: 'keep', title: 'Надеть',
          reason: (breakthrough
            ? `Кампания уверенно усиливается (${campDeltaStr}), плюс пробит 0% на «${primaryFight.label}» (${primaryFight.winsB}/512 побед).`
            : `Уверенный рост в кампании (${campDeltaStr}).`) + dungCaveat
        };
      }
      if (camp.down) {
        return {
          status: 'sell', title: 'Продать',
          reason: `В сумме по этапам кампании текущий вариант сильнее (${campDeltaStr}).` + (dungeons.up ? ' Прирост в данжах не перекрывает просадку кампании.' : '')
        };
      }
      if (breakthrough) {
        const dungCaveat = severeDungeonDrop ? ` Осторожно: подземелья просели (${dungDeltaStr}${worstNote}).` : '';
        return { status: 'keep', title: 'Надеть', reason: `На этапе «${primaryFight.label}» пробит 0% (${primaryFight.winsB}/512 побед) без просадки по урону.` + dungCaveat };
      }
      if (dungeons.up) {
        const strictDungGuard = worstDrop <= -0.10;
        const strictDpsDrop = before && after && after.realTotalDps < before.realTotalDps * 0.995;
        if (strictDungGuard || (strictDpsDrop && camp.mean <= 0)) {
          if (strictDungGuard && (strictDpsDrop || camp.mean < -0.001)) {
            return { status: 'sell', title: 'Продать', reason: `В кампании нет роста (${campDeltaStr}), падает DPS и обваливается данж «${worstDungeon.label}» (${fmt(100 * worstDrop, 1)} п. п.).` };
          }
          return { status: 'warn', suggestAutoStages: false, title: 'Спорно (перекос данжей)', reason: `Среднее по данжам выросло (${dungDeltaStr}), но ${strictDungGuard ? `обвалился «${worstDungeon.label}» (${fmt(100 * worstDrop, 1)} п. п.)` : `просел общий DPS`}. Надевай, только если уверен.` };
        }
        return { status: 'keep', title: 'Надеть', reason: `В кампании значимой разницы нет (${campDeltaStr}), но подземелья уверенно выросли (${dungDeltaStr}).` };
      }
      if (dungeons.down) {
        const paperNote = (mixedCampScale && c2.better)
          ? ` Сдвиг только по HP врагов на 0% этапе «${c2.label}» (${c2.deltaText}) не перекрывает просадку данжей.`
          : '';
        return { status: 'sell', title: 'Продать', reason: `В кампании значимого прироста нет (${campDeltaStr}), а подземелья просели (${dungDeltaStr}${worstNote}).${paperNote}` };
      }
      if (mixedCampScale && c2.better && !c1.worse && c1.active.mean >= -0.001) {
        return { status: 'keep', title: 'Надеть', reason: `На «${c1.label}» и в данжах без потерь, при этом вырос прогресс по HP врагов на «${c2.label}» (${c2.deltaText}).` };
      }
      if (direct) {
        return { status: 'keep', title: 'Надеть', reason: 'Бои в пределах погрешности, но новый вариант напрямую улучшает текущий без потерь.' };
      }
      return { status: 'sell', title: 'Продать', reason: 'Значимого прироста (≥ 0,5 п. п.) ни в кампании, ни в подземельях нет. Оставь текущий вариант.' };
    }

    async function evaluatePair(p, q, target, onStep) {
      const before = calculateStats(p, libs);
      const after = calculateStats(q, libs);
      const nBlocks = 16, blockSize = 32, totalRuns = nBlocks * blockSize;
      const activeFights = state.fights.filter(isSupportedFight);
      const blockResults = await runPairedBlocks(before, after, p, q, activeFights, nBlocks, blockSize, onStep);

      const perFight = activeFights.map(f => ({
        ...f, label: fightLabel(f), winsA: 0, winsB: 0, progSumA: 0, progSumB: 0, winDiffs: [], progDiffs: []
      }));
      for (let b = 0; b < nBlocks; b++) {
        for (let j = 0; j < perFight.length; j++) {
          const cell = blockResults[b][j], rec = perFight[j];
          rec.winsA += cell.wa; rec.winsB += cell.wb;
          rec.progSumA += cell.pa; rec.progSumB += cell.pb;
          rec.winDiffs.push((cell.wb - cell.wa) / blockSize);
          rec.progDiffs.push((cell.pb - cell.pa) / blockSize);
        }
      }
      const fightMetrics = perFight.map(rec => {
        const winSt = pairedStats(rec.winDiffs, ROW_MIN_DELTA);
        const progSt = pairedStats(rec.progDiffs, ROW_MIN_DELTA);
        const maxWins = Math.max(rec.winsA, rec.winsB);
        const useProg = (rec.winsA === 0 && rec.winsB === 0) || (maxWins <= 5 && !winSt.up && !winSt.down);
        const active = useProg ? progSt : winSt;
        const deltaPp = 100 * active.mean;
        return {
          ...rec, winSt, progSt, useProg, active,
          better: active.up, worse: active.down,
          winRateA: (100 * rec.winsA) / totalRuns,
          winRateB: (100 * rec.winsB) / totalRuns,
          progA: (100 * rec.progSumA) / totalRuns,
          progB: (100 * rec.progSumB) / totalRuns,
          deltaText: (deltaPp >= 0 ? '+' : '') + fmt(deltaPp, 1) + (useProg ? ' п. п. HP врагов' : ' п. п. побед')
        };
      });

      const summary = summarizeMetrics(fightMetrics, nBlocks, totalRuns);
      fightMetrics.forEach(m => {
        if (m === summary.primaryFight) m.roleTag = 'главный';
        else if (m.role === 'campaign' || m.role === 'primary') m.roleTag = 'след.';
        else m.roleTag = 'данж';
      });

      let direct = false;
      let styleWarning = '';
      if (target.kind === 'item') {
        const slot = target.slot;
        const x = p.items[slot], y = q.items[slot];
        const sameWeaponProfile = slot !== 'Weapon' || (
          before.isRangedWeapon === after.isRangedWeapon &&
          before.combatIsRanged === after.combatIsRanged &&
          before.hasProjectile === after.hasProjectile &&
          Math.abs((before.weaponAttackRange || 0) - (after.weaponAttackRange || 0)) < 1e-6 &&
          Math.abs((before.weaponWindupTime || 0) - (after.weaponWindupTime || 0)) < 1e-6 &&
          Math.abs((before.weaponAttackDuration || 0) - (after.weaponAttackDuration || 0)) < 1e-6
        );
        if (slot === 'Weapon' && before.isRangedWeapon !== after.isRangedWeapon) {
          const wastedStat = after.isRangedWeapon ? 'MeleeDamageMulti' : 'RangedDamageMulti';
          const wastedVal = (after.isRangedWeapon ? after.meleeDamageMultiplier : after.rangedDamageMultiplier) * 100;
          if (wastedVal > 0.1) {
            styleWarning = ` Смена стиля (${before.isRangedWeapon ? 'Дальнее → Ближнее' : 'Ближнее → Дальнее'}): на комплекте простаивает +${fmt(wastedVal, 1)}% «${STAT_NAMES[wastedStat]}».`;
          }
        }
        const subCheck = sameOrBetterSubstats(x?.secondaryStats, y?.secondaryStats);
        const baseNotWorse = after.itemDamage + 1e-6 >= before.itemDamage && after.itemHealth + 1e-6 >= before.itemHealth;
        const baseBetter = after.itemDamage > before.itemDamage + 1e-6 || after.itemHealth > before.itemHealth + 1e-6;
        direct = sameWeaponProfile && subCheck.ok && baseNotWorse && (subCheck.strictlyBetter || baseBetter);
      } else if (target.kind === 'mount') {
        const x = p.mount?.active, y = q.mount?.active;
        if (!x) direct = true;
        else {
          const subCheck = sameOrBetterSubstats(x.secondaryStats, y.secondaryStats);
          const flatNotWorse = after.mountDamage + 1e-6 >= before.mountDamage && after.mountHealth + 1e-6 >= before.mountHealth;
          const flatBetter = after.mountDamage > before.mountDamage + 1e-6 || after.mountHealth > before.mountHealth + 1e-6;
          direct = subCheck.ok && flatNotWorse && (subCheck.strictlyBetter || flatBetter);
        }
      }

      const mode = state.priorityMode || 'campaign';
      const dec = decideVerdict({ summary, direct, mode, before, after });
      const longTermWarning = (target.kind === 'item' && (dec.status === 'keep' || (dec.status === 'warn' && !dec.suggestAutoStages)))
        ? checkLongTermRisk(p.items?.[target.slot], q.items?.[target.slot])
        : '';

      return {
        status: dec.status, title: dec.title, reason: dec.reason + styleWarning,
        suggestAutoStages: !!dec.suggestAutoStages, longTermWarning, mixedCampScale: summary.mixedCampScale,
        fightMetrics, camp: summary.camp, dungeons: summary.dungeons, balanced: summary.balanced, before, after
      };
    }

    function nextFightStage(f) {
      if (f.type === 'main') {
        const cands = [
          { ...f, stage: f.stage + 1 },
          { ...f, tier: f.tier + 1, stage: 1 },
          { ...f, diff: (f.diff || 0) + 1, tier: 1, stage: 1 }
        ];
        const maxDiff = libs.mainBattleConfig?.DifficultyScaling?.length || 3;
        for (const c of cands) {
          if (c.diff < maxDiff && validateFightRow(c)) return c;
        }
        return null;
      }
      const nextLvl = (f.tier - 1) * 10 + (f.stage - 1) + 1;
      const cand = { ...f, tier: Math.floor(nextLvl / 10) + 1, stage: (nextLvl % 10) + 1 };
      return validateFightRow(cand) ? cand : null;
    }

    function bindStageBumpButtons() {
      $('table').querySelectorAll('.stage-bump').forEach(btn => {
        btn.onclick = () => {
          const key = btn.dataset.key;
          const idx = state.fights.findIndex(f => f.key === key);
          if (idx < 0) return;
          const next = nextFightStage(state.fights[idx]);
          if (!next) return;
          state.fights[idx] = next;
          renderFightsSettings();
          persistState({ dirty: true });
          btn.textContent = `✓ → ${next.tier}-${next.stage}`;
          btn.disabled = true;
          $('stagesStatus').textContent = `Этап «${next.title}» сдвинут до ${fightLabel(next)}.`;
        };
      });
    }

    function combinationsOfK(items, maxK) {
      const k = Math.min(maxK, items.length);
      const out = [], cur = [];
      const walk = start => {
        if (cur.length === k) { out.push([...cur]); return; }
        for (let i = start; i < items.length; i++) {
          cur.push(items[i]);
          walk(i + 1);
          cur.pop();
        }
      };
      walk(0);
      return out;
    }

    function buildProfileWithPets(baseP, petsList) {
      const q = structuredClone(baseP);
      q.pets = q.pets || { active: [], collection: {}, savedBuilds: [] };
      q.pets.active = petsList.map(p => structuredClone(p));
      return q;
    }

    function buildProfileWithMount(baseP, mountObj) {
      const q = structuredClone(baseP);
      q.mount = q.mount || { collection: {}, savedBuilds: [] };
      q.mount.active = structuredClone(mountObj);
      return q;
    }

    async function runComboOptimizer({ combos, baseForTest, activeFights, curKey, onLabel, buildHeaderHtml, applyBtnText, lvlNote, historyKind }) {
      const panel = $('panel');
      panel.hidden = false;
      panel.dataset.status = 'info';
      $('table').textContent = '';
      $('diff').textContent = '';
      $('statsbox').textContent = '';
      if ($('longTermWarn')) $('longTermWarn').hidden = true;
      $('apply').hidden = true;
      $('inlineAutoStages').hidden = true;
      candidateProfile = null;
      candidateOnApply = null;

      const controls = [
        ...$('form').elements, $('reset'), $('undo'), $('autoStagesBtn'),
        $('addDropPetBtn'), $('runPetsOptBtn'), $('runSkillsOptBtn'),
        $('addDropMountBtn'), $('runMountsOptBtn'), $('runFairyOptBtn')
      ];
      controls.forEach(x => { if (x) x.disabled = true; });
      const t0 = performance.now();
      const mode = state.priorityMode || 'campaign';

      try {
        let contenders;
        if (combos.length <= 12) {
          contenders = combos.filter(c => c.key !== curKey);
        } else {
          const probeFights = mode === 'dungeons' && activeFights.length >= 4
            ? [activeFights[2], activeFights[3]]
            : activeFights;
          const fastTasks = combos.map(c => ({ cmd: 'fastCombo', profile: c.qSim, fights: probeFights, probe: 16 }));
          const fastRes = await runWorkerTasks(
            fastTasks,
            t => {
              const st = calculateStats(t.profile, libs);
              const r1 = runFightSync(st, t.profile, t.fights[0], 1, t.probe);
              const r2 = runFightSync(st, t.profile, t.fights[1], 1, t.probe);
              return {
                score: (((r1.wins + r1.lostProgress) / t.probe) * 0.65 + ((r2.wins + r2.lostProgress) / t.probe) * 0.35) * 1000,
                dps: st.realTotalDps || 0,
                hp: st.totalHealth || 0
              };
            },
            (done, total, th) => { $('verdict').textContent = `Быстрый отбор · ${done}/${total}` + (th > 1 ? ` (${th} п.)` : ''); }
          );

          const pool = combos.map((c, i) => ({ ...c, ...fastRes[i] })).filter(c => c.key !== curKey);
          const byScore = [...pool].sort((a, b) => b.score - a.score || (b.dps * Math.sqrt(Math.max(1, b.hp))) - (a.dps * Math.sqrt(Math.max(1, a.hp))));
          const byHp = [...pool].sort((a, b) => b.hp - a.hp || b.score - a.score);
          const byDps = [...pool].sort((a, b) => b.dps - a.dps || b.score - a.score);

          const picked = new Map();
          const addTop = (arr, limit) => {
            for (const item of arr) {
              if (picked.size >= 12) break;
              if (!picked.has(item.key)) {
                picked.set(item.key, item);
                if (--limit <= 0) break;
              }
            }
          };
          addTop(byScore, 8);
          addTop(byHp, 2);
          addTop(byDps, 2);
          addTop(byScore, 12);
          contenders = [...picked.values()];
        }

        if (!contenders.length) {
          panel.dataset.status = 'sell';
          $('verdict').textContent = 'Оставить текущий вариант';
          $('reason').textContent = 'Нет новых уникальных вариантов для сравнения с текущим составом.';
          return;
        }

        const nBlocks = 16, blockSize = 32, totalRuns = nBlocks * blockSize;
        const before = calculateStats(baseForTest, libs);
        const evaluated = [];

        for (let cIdx = 0; cIdx < contenders.length; cIdx++) {
          const cont = contenders[cIdx];
          const after = calculateStats(cont.qSim, libs);
          const blockResults = await runPairedBlocks(before, after, baseForTest, cont.qSim, activeFights, nBlocks, blockSize, (step, th) => {
            $('verdict').textContent = `Точный тест ${cIdx + 1}/${contenders.length} · ${step}/16` + (th > 1 ? ` (${th} п.)` : '');
          });
          const perFight = activeFights.map(f => ({
            ...f, label: fightLabel(f), winsA: 0, winsB: 0, progSumA: 0, progSumB: 0, winDiffs: [], progDiffs: []
          }));
          for (let b = 0; b < nBlocks; b++) {
            for (let j = 0; j < perFight.length; j++) {
              const cell = blockResults[b][j], rec = perFight[j];
              rec.winsA += cell.wa; rec.winsB += cell.wb;
              rec.progSumA += cell.pa; rec.progSumB += cell.pb;
              rec.winDiffs.push((cell.wb - cell.wa) / blockSize);
              rec.progDiffs.push((cell.pb - cell.pa) / blockSize);
            }
          }
          const fightMetrics = perFight.map(rec => {
            const winSt = pairedStats(rec.winDiffs, ROW_MIN_DELTA);
            const progSt = pairedStats(rec.progDiffs, ROW_MIN_DELTA);
            const maxWins = Math.max(rec.winsA, rec.winsB);
            const useProg = (rec.winsA === 0 && rec.winsB === 0) || (maxWins <= 5 && !winSt.up && !winSt.down);
            const active = useProg ? progSt : winSt;
            const deltaPp = 100 * active.mean;
            return {
              ...rec, useProg, active, better: active.up, worse: active.down,
              winRateA: (100 * rec.winsA) / totalRuns, winRateB: (100 * rec.winsB) / totalRuns,
              progA: (100 * rec.progSumA) / totalRuns, progB: (100 * rec.progSumB) / totalRuns,
              deltaPp,
              deltaText: (deltaPp >= 0 ? '+' : '') + fmt(deltaPp, 1) + (useProg ? ' п. п. HP врагов' : ' п. п. побед')
            };
          });
          const summary = summarizeMetrics(fightMetrics, nBlocks, totalRuns);
          const dec = decideVerdict({ summary, direct: !!cont.direct, mode, before, after });
          const beatsCurrent = dec.status === 'keep';
          evaluated.push({ ...cont, after, fightMetrics, ...summary, beatsCurrent, dec });
        }

        evaluated.sort((a, b) =>
          (Number(b.beatsCurrent) - Number(a.beatsCurrent)) ||
          (mode === 'dungeons'
            ? (b.dungeons.mean - a.dungeons.mean) || (b.camp.mean - a.camp.mean)
            : (mode === 'balanced'
              ? (b.balanced.mean - a.balanced.mean)
              : (b.camp.mean - a.camp.mean) || (b.dungeons.mean - a.dungeons.mean))) ||
          (b.after.realTotalDps - a.after.realTotalDps)
        );

        const best = evaluated[0];
        const sec = ((performance.now() - t0) / 1000).toFixed(2);
        const campStr = (best.camp.mean >= 0 ? '+' : '') + fmt(100 * best.camp.mean, 1) + ' п. п.';

        if (!best.beatsCurrent) {
          const isWarn = best.dec.status === 'warn';
          panel.dataset.status = isWarn ? 'warn' : 'sell';
          $('verdict').textContent = isWarn ? best.dec.title : 'Оставить текущий вариант';
          $('reason').textContent = (isWarn
            ? best.dec.reason
            : 'Ни один новый вариант не даёт чистого прироста без обвала данжей.') + lvlNote;
          $('inlineAutoStages').hidden = !best.dec.suggestAutoStages;
          if (isWarn && !best.dec.suggestAutoStages) {
            candidateProfile = best.qApply;
            candidateSummary = `${historyKind}: ${campStr}`;
            candidateOnApply = best.onApply || null;
            $('apply').textContent = applyBtnText;
            $('apply').hidden = false;
          }
        } else {
          panel.dataset.status = 'keep';
          $('verdict').textContent = 'Найден вариант сильнее';
          $('reason').textContent = onLabel(best, campStr) + lvlNote;
          candidateProfile = best.qApply;
          candidateSummary = `${historyKind}: ${campStr}`;
          candidateOnApply = best.onApply || null;
          $('apply').textContent = applyBtnText;
          $('apply').hidden = false;
        }

        const rowsHtml = best.fightMetrics.map(m => {
          const cell = (wr, pr, isZero) => isZero
            ? `0%<br><small>HP врагов ${fmt(pr, 1)}%</small>`
            : (wr < 100 ? `${fmt(wr, 1)}%<br><small>HP ${fmt(pr, 1)}%</small>` : '100%');
          const dText = (m.deltaPp >= 0 ? '+' : '') + fmt(m.deltaPp, 1) + (m.useProg ? ' п. п. HP' : ' п. п.');
          const cls = m.better ? 'pos' : m.worse ? 'neg' : 'neu';
          const bump = (m.winRateA === 100 && m.winRateB === 100 && nextFightStage(m))
            ? ` <button type="button" class="secondary mini stage-bump" data-key="${escHtml(m.key)}">+1 этап</button>` : '';
          return `<tr><td>${m.label}${bump}</td><td>${cell(m.winRateA, m.progA, m.winsA === 0)}</td><td>${cell(m.winRateB, m.progB, m.winsB === 0)}</td><td class="${cls}">${dText}</td></tr>`;
        }).join('');

        $('table').innerHTML = buildHeaderHtml(best) + '<tr><th>Бой</th><th>Сейчас</th><th>Лучший вариант</th><th>Сдвиг</th></tr>' + rowsHtml;
        bindStageBumpButtons();
        $('diff').textContent = `Проверено вариантов: ${combos.length} (полный тест топ-${contenders.length}) · Кампания: ${campStr} · ${sec} с`;
        $('statsbox').innerHTML =
          `<span>Урон: <b>${fmtInt(before.totalDamage)} → ${fmtInt(best.after.totalDamage)}</b>${fmtDeltaPct(before.totalDamage, best.after.totalDamage)}</span>` +
          `<span>DPS: <b>${fmtInt(before.realTotalDps)} → ${fmtInt(best.after.realTotalDps)}</b>${fmtDeltaPct(before.realTotalDps, best.after.realTotalDps)}</span>` +
          `<span>HP: <b>${fmtInt(before.totalHealth)} → ${fmtInt(best.after.totalHealth)}</b>${fmtDeltaPct(before.totalHealth, best.after.totalHealth)}</span>` +
          `<span>Отхил/с: <b>${fmtInt(before.realTotalHps)} → ${fmtInt(best.after.realTotalHps)}</b>${fmtDeltaPct(before.realTotalHps, best.after.realTotalHps)}</span>`;

        pushHistoryEntry({
          target: historyKind,
          verdict: best.beatsCurrent ? 'Надеть' : (best.dec.status === 'warn' ? best.dec.title : 'Оставить'),
          delta: `Кампания ${campStr}, DPS${fmtDeltaPct(before.realTotalDps, best.after.realTotalDps)}`
        });
      } catch (err) {
        panel.dataset.status = 'sell';
        $('verdict').textContent = 'Расчёт прерван';
        $('reason').textContent = String(err);
      } finally {
        controls.forEach(x => { if (x) x.disabled = false; });
        syncFormToTarget();
      }
    }

    async function optimizeMounts() {
      const includeActive = $('mountsIncludeActive')?.checked ?? true;
      const equalizeLevel = $('mountsEqualizeLevel')?.checked ?? true;
      const curM = state.profile.mount?.active;
      const baseLvl = curM ? (Number(curM.level) || 1) : 1;
      const pool = [];
      if (includeActive && curM) pool.push({ tag: 'Текущий маунт', isCurrent: true, benchIdx: -1, mount: curM });
      (state.droppedMounts || []).forEach((mount, idx) => {
        pool.push({ tag: `Выпал #${idx + 1}`, isCurrent: false, benchIdx: idx, mount });
      });
      if (!pool.length) { alert('Добавь хотя бы одного выпавшего маунта на скамейку.'); return; }

      const effLvlOf = m => {
        const maxM = maxLevelInUpgrade(libs.mountUpgradeLibrary, m.rarity);
        const own = Number(m.level) || 1;
        return equalizeLevel ? Math.min(maxM, Math.max(own, baseLvl)) : own;
      };
      const mountSig = (m, lvl) => `${m.rarity}|${Number(m.id) || 0}|${lvl}|${JSON.stringify(m.secondaryStats || [])}`;
      const curKey = curM ? mountSig(curM, Number(curM.level) || 1) : 'none';

      const seen = new Set();
      const combos = [];
      for (const item of pool) {
        const lvl = item.isCurrent ? (Number(item.mount.level) || 1) : effLvlOf(item.mount);
        const key = mountSig(item.mount, lvl);
        if (seen.has(key)) continue;
        seen.add(key);
        const realM = structuredClone(item.mount);
        const simM = { ...realM, level: lvl };
        combos.push({
          item,
          effLvl: lvl,
          key,
          qSim: buildProfileWithMount(state.profile, simM),
          qApply: buildProfileWithMount(state.profile, equalizeLevel ? simM : realM),
          onApply: item.benchIdx >= 0 ? () => {
            state.droppedMounts.splice(item.benchIdx, 1);
            renderDroppedMountsBox();
          } : null
        });
      }

      const activeFights = state.fights.filter(isSupportedFight);

      await runComboOptimizer({
        combos,
        baseForTest: state.profile,
        activeFights,
        curKey,
        historyKind: 'Подбор маунта',
        lvlNote: equalizeLevel && curM ? ` Оценка с переносом уровня (ур. ${baseLvl}).` : ' Оценка по текущим уровням.',
        applyBtnText: equalizeLevel && curM ? `Я надел этого маунта (ур. ${baseLvl})` : 'Я надел этого маунта в игре',
        onLabel: (best, campStr) =>
          `Лучший маунт [${best.item.tag}] — ${mountShortLabel({ ...best.item.mount, level: best.effLvl })} (${campStr} в кампании).`,
        buildHeaderHtml: best =>
          `<tr><td colspan="4" style="text-align:left;background:var(--subcard)"><b>Победитель [${escHtml(best.item.tag)}]:</b> ${escHtml(mountShortLabel({ ...best.item.mount, level: best.effLvl }))}</td></tr>`
      });
    }

    async function optimizeFairyOnly() {
      const includeNone = $('fairyIncludeNone')?.checked ?? true;
      const curFairy = state.profile.misc?.fairy;
      const curName = curFairy?.name || null;
      const curLvl = curName ? Math.max(1, Math.min(20, Number(curFairy.level) || 1)) : 0;
      const curKey = `${curName || 'none'}:${curLvl}`;

      const candidates = [];
      if (includeNone) candidates.push({ name: null, level: 0 });
      for (const fn of ['Lora', 'Mira', 'Tira']) {
        const lvl = Math.max(1, Math.min(20, Number($('fairyLvl' + fn)?.value) || 1));
        candidates.push({ name: fn, level: lvl });
      }

      const combos = candidates.map(c => {
        const q = structuredClone(state.profile);
        q.misc = q.misc || {};
        q.misc.fairy = { name: c.name, level: c.name ? c.level : (state.profile.misc?.fairy?.level || 1) };
        return {
          fairy: c.name,
          fairyLvl: c.level,
          key: `${c.name || 'none'}:${c.name ? c.level : 0}`,
          qSim: q,
          qApply: q
        };
      });

      const activeFights = state.fights.filter(isSupportedFight);
      await runComboOptimizer({
        combos,
        baseForTest: state.profile,
        activeFights,
        curKey,
        historyKind: 'Подбор феи',
        lvlNote: '',
        applyBtnText: 'Я поставил эту фею в игре',
        onLabel: (best, campStr) => best.fairy
          ? `Лучшая фея: ${best.fairy} ур. ${best.fairyLvl} (${FAIRY_INFO[best.fairy] || ''}) · ${campStr} в кампании.`
          : `Вариант «Без феи» показывает себя лучше (${campStr} в кампании).`,
        buildHeaderHtml: best => {
          const fText = best.fairy ? `${best.fairy} ур. ${best.fairyLvl} (${FAIRY_INFO[best.fairy] || ''})` : 'Без феи';
          return `<tr><td colspan="4" style="text-align:left;background:var(--subcard)"><b>Лучший выбор:</b> ${escHtml(fText)}</td></tr>`;
        }
      });
    }

    async function optimizePets() {
      const includeActive = $('petsIncludeActive').checked;
      const transferLevels = $('petsEqualizeLevel').checked;
      const active = (state.profile.pets?.active || []).map((pet, idx) => ({
        tag: `Текущий #${idx + 1}`,
        isCurrent: true,
        slotIdx: idx,
        benchIdx: -1,
        pet
      }));
      const drops = (state.droppedPets || []).map((pet, idx) => ({
        tag: `Выпал #${idx + 1}`,
        isCurrent: false,
        slotIdx: -1,
        benchIdx: idx,
        pet
      }));
      const pool = includeActive ? [...active, ...drops] : drops;
      if (!pool.length) { alert('Добавь хотя бы одного выпавшего питомца.'); return; }
      if (pool.length < 3 && active.length >= 3) {
        alert('На скамейке меньше 3 питомцев — включи галочку «Учитывать текущих активных питомцев», чтобы собрать полную тройку.');
        return;
      }

      const rarRank = r => {
        const idx = RARITIES.indexOf(r);
        return idx >= 0 ? idx : -1;
      };
      const subSum = p => (p.secondaryStats || []).reduce((s, x) => s + (Number(x.value) || 0), 0);

      const assignLevels = combo => {
        const keptSlots = new Set(combo.filter(x => x.isCurrent).map(x => x.slotIdx));
        const freedLevels = active
          .filter(a => !keptSlots.has(a.slotIdx))
          .map(a => Number(a.pet.level) || 1)
          .sort((a, b) => b - a);

        const newcomers = combo
          .map((x, idx) => ({ x, idx }))
          .filter(item => !item.x.isCurrent)
          .sort((a, b) => (rarRank(b.x.pet.rarity) - rarRank(a.x.pet.rarity)) || (subSum(b.x.pet) - subSum(a.x.pet)));

        const newcomerLvlMap = new Map();
        newcomers.forEach((item, rankIdx) => {
          const own = Number(item.x.pet.level) || 1;
          const inherited = transferLevels ? (freedLevels[rankIdx] || 1) : own;
          const maxL = maxLevelInUpgrade(libs.petUpgradeLibrary, item.x.pet.rarity);
          newcomerLvlMap.set(item.idx, Math.min(maxL, Math.max(own, inherited)));
        });

        return combo.map((x, idx) => {
          const lvl = x.isCurrent ? (Number(x.pet.level) || 1) : newcomerLvlMap.get(idx);
          return { ...x, effLvl: lvl, effPet: { ...structuredClone(x.pet), level: lvl } };
        });
      };

      const petSig = p => `${p.rarity}|${Number(p.id) || 0}|${Number(p.level) || 1}|${JSON.stringify(p.secondaryStats || [])}`;
      const comboSig = petsArr => petsArr.map(petSig).sort().join('||');
      const curKey = comboSig(active.map(x => x.pet));

      const seen = new Set();
      const combos = [];
      for (const rawCombo of combinationsOfK(pool, 3)) {
        const resolved = assignLevels(rawCombo);
        const effPets = resolved.map(r => r.effPet);
        const key = comboSig(effPets);
        if (seen.has(key)) continue;
        seen.add(key);
        const qSim = buildProfileWithPets(state.profile, effPets);
        const usedBenchIndices = resolved.filter(r => !r.isCurrent && r.benchIdx >= 0).map(r => r.benchIdx).sort((a, b) => b - a);
        combos.push({
          resolved,
          key,
          qSim,
          qApply: qSim,
          onApply: usedBenchIndices.length ? () => {
            for (const idx of usedBenchIndices) state.droppedPets.splice(idx, 1);
            renderDroppedPetsBox();
          } : null
        });
      }

      const activeFights = state.fights.filter(isSupportedFight);
      const curLvlsStr = active.map(x => Number(x.pet.level) || 1).join('/');

      await runComboOptimizer({
        combos,
        baseForTest: state.profile,
        activeFights,
        curKey,
        historyKind: 'Подбор петов',
        lvlNote: transferLevels
          ? ` Учтён перенос уровней заменяемых слотов (текущие уровни: ${curLvlsStr}).`
          : ' Оценка по текущим уровням без переноса.',
        applyBtnText: 'Я поставил эту тройку в игре',
        onLabel: (best, campStr) => {
          const taken = best.resolved.filter(x => !x.isCurrent).map(x => `${x.tag} → ур. ${x.effLvl}`);
          const kept = new Set(best.resolved.filter(x => x.isCurrent).map(x => x.tag));
          const removed = active.filter(x => !kept.has(x.tag)).map(x => `${x.tag} (ур. ${x.pet.level})`);
          return `Лучшая тройка даёт ${campStr} в кампании. ` +
            (taken.length ? `Берём: ${taken.join(', ')}. ` : '') +
            (removed.length ? `Убираем (можно слить): ${removed.join(', ')}.` : '');
        },
        buildHeaderHtml: best => {
          const list = best.resolved.map((x, idx) =>
            `<li><b>Слот #${idx + 1}</b> [${escHtml(x.tag)}]: ${escHtml(petShortLabel(x.effPet))}</li>`
          ).join('');
          return `<tr><td colspan="4" style="text-align:left;background:var(--subcard)"><b>Состав лучшей тройки:</b><ul style="margin:4px 0 0 18px;padding:0">${list}</ul></td></tr>`;
        }
      });
    }

    async function optimizeSkillsAndFairy() {
      const picked = [];
      $('skillsCheckList').querySelectorAll('.sk-pick:checked').forEach(cb => {
        const id = cb.dataset.id;
        const lvlEl = $('skillsCheckList').querySelector(`.sk-lvl[data-id="${CSS.escape(id)}"]`);
        const level = Math.max(1, Number(lvlEl?.value) || 1);
        picked.push({ id, rarity: libs.skillLibrary?.[id]?.Rarity || 'Common', level, evolution: 0, ascensionLevel: 0 });
      });
      if (!picked.length) { alert('Отметь хотя бы один навык.'); return; }

      const testFairies = $('fairyTestMode').value === 'all';
      const fairyLvl = Math.max(1, Math.min(20, Number($('fairyTestLevel').value) || 1));
      const curFairy = state.profile.misc?.fairy?.name || null;
      const fairyOptions = testFairies ? [null, 'Lora', 'Mira', 'Tira'] : [curFairy];

      const skillTrios = combinationsOfK(picked, 3);
      const comboKeyOf = (eq, fName) => eq.map(s => `${s.id}:${s.level}`).sort().join('|') + '||' + (fName || 'none') + ':' + (fName ? fairyLvl : 0);
      const curKey = comboKeyOf(state.profile.skills?.equipped || [], curFairy);

      const combos = [];
      for (const trio of skillTrios) {
        for (const fName of fairyOptions) {
          const q = structuredClone(state.profile);
          q.skills = q.skills || { equipped: [], collection: {}, passives: {} };
          q.skills.equipped = trio.map(s => ({ ...s }));
          q.skills.passives = { ...(q.skills.passives || {}) };
          for (const s of trio) q.skills.passives[s.id] = Math.max(q.skills.passives[s.id] || 0, s.level);
          q.misc = q.misc || {};
          q.misc.fairy = { name: fName, level: fName ? fairyLvl : (state.profile.misc?.fairy?.level || 1) };
          combos.push({ trio, fairy: fName, fairyLvl, key: comboKeyOf(trio, fName), qSim: q, qApply: q });
        }
      }

      const activeFights = state.fights.filter(isSupportedFight);
      await runComboOptimizer({
        combos, baseForTest: state.profile, activeFights, curKey,
        historyKind: 'Навыки и фея',
        lvlNote: '',
        applyBtnText: 'Я поставил эти навыки и фею в игре',
        onLabel: (best, campStr) =>
          `Лучшая связка даёт ${campStr} в кампании: ` +
          best.trio.map(s => `${SKILL_NAMES[s.id] || s.id} (ур.${s.level})`).join(' + ') +
          (best.fairy ? ` · Фея: ${best.fairy} ур.${best.fairyLvl}.` : ' · Без феи.'),
        buildHeaderHtml: best => {
          const list = best.trio.map((s, i) => `<li><b>Слот #${i + 1}:</b> ${escHtml(SKILL_NAMES[s.id] || s.id)} · ур. ${s.level}</li>`).join('');
          const fText = best.fairy ? `${best.fairy} ур. ${best.fairyLvl} (${FAIRY_INFO[best.fairy] || ''})` : 'Без феи';
          return `<tr><td colspan="4" style="text-align:left;background:var(--subcard)"><b>Лучшая связка:</b><ul style="margin:4px 0 0 18px;padding:0">${list}<li><b>Фея:</b> ${escHtml(fText)}</li></ul></td></tr>`;
        }
      });
    }

    function renderAnalyticsStatic() {
      const st = calculateStats(state.profile, libs, { attribution: true });
      const mult = st.attackSpeedMultiplier || 1;
      const dur = st.weaponAttackDuration || 1.5;
      const curTicks = attackCycleTicks(mult, dur);
      const curSec = attackIntervalSeconds(mult, dur);

      let lo = 1, hi = mult;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (attackCycleTicks(mid, dur) <= curTicks) hi = mid;
        else lo = mid;
      }
      const surplusPct = Math.max(0, (mult - hi) * 100);

      let nextSpeedHtml = 'достигнут максимум частоты ударов';
      if (attackCycleTicks(mult + 10, dur) < curTicks) {
        let a = mult, b = mult + 10;
        for (let i = 0; i < 45; i++) {
          const mid = (a + b) / 2;
          if (attackCycleTicks(mid, dur) < curTicks) b = mid;
          else a = mid;
        }
        const needPct = (b - mult) * 100;
        nextSpeedHtml = `нужно ещё <b>+${fmt(needPct, 2)}%</b> скорости атаки (будет ${curTicks - 1} тиков = ${fmt((curTicks - 1) * 0.1, 1)} с)`;
      }

      const eqSkills = state.profile.skills?.equipped || [];
      const curCdr = st.skillCooldownReduction || 0;
      const skillBpRows = eqSkills.map(sk => {
        const cfg = libs.skillLibrary?.[sk.id];
        if (!cfg) return '';
        const bps = cooldownBreakpoints(cfg.Cooldown || 0, cfg.ActiveDuration || 0, curCdr, 1);
        const curCdTicks = bps[0]?.cooldownTicks || skillPhaseTicks((cfg.Cooldown || 0) * (1 - curCdr));
        let nextTxt = 'максимум';
        if (bps[1] && curCdr < 0.999) {
          const addedItemCdr = ((bps[1].reduction - curCdr) / (1 - curCdr)) * 100;
          nextTxt = `ещё <b>+${fmt(addedItemCdr, 2)}%</b> КД (−0,1 с)`;
        }
        return `<li><b>${escHtml(SKILL_NAMES[sk.id] || sk.id)}:</b> откат ${fmt(curCdTicks * 0.1, 1)} с (${curCdTicks} тиков) → до след. ступеньки ${nextTxt}</li>`;
      }).join('');

      $('breakpointsBox').innerHTML =
        `<p><b>Скорость атаки:</b> сейчас <b>×${fmt(mult, 3)}</b> → 1 удар за <b>${fmt(curSec, 1)} с</b> (${curTicks} тиков). Запас сверх текущей ступеньки: <b>+${fmt(surplusPct, 2)}%</b>. До следующей ступеньки: ${nextSpeedHtml}.</p>` +
        `<p><b>Перезарядка навыков (сейчас ${fmt(curCdr * 100, 1)}%):</b></p><ul style="margin:4px 0 0 18px;padding:0">${skillBpRows || '<li>Навыки не надеты</li>'}</ul>`;

      const attr = st.attribution?.byStat || {};
      const renderBucket = (key, title, totalVal) => {
        const rows = (attr[key] || []).map(c => {
          const valStr = c.op === 'mul' ? `×${fmt(c.value, 3)}` : `+${fmtInt(c.value)}`;
          return `<tr><td>${escHtml(c.label)}${c.detail ? ' <small>(' + escHtml(c.detail) + ')</small>' : ''}</td><td>${valStr}</td></tr>`;
        }).join('');
        return `<div class="attrblock"><b>${title}: ${fmtInt(totalVal)}</b><table>${rows}</table></div>`;
      };
      $('attributionBox').innerHTML =
        renderBucket(TOTAL_DAMAGE_KEY, 'Урон', st.totalDamage) +
        renderBucket(TOTAL_HEALTH_KEY, 'Здоровье', st.totalHealth) +
        renderBucket(TOTAL_POWER_KEY, 'Сила', st.power);
    }

    async function runSubstatRanking() {
      const btn = $('runSubstatRankBtn');
      const out = $('substatRankOut');
      btn.disabled = true;
      out.innerHTML = '<small>Считаю вклад каждого сабстата на кампании...</small>';
      try {
        const stBefore = calculateStats(state.profile, libs);
        const fights = [state.fights[0], state.fights[1]];
        const runs = 128;
        const base1 = runFightSync(stBefore, state.profile, fights[0], 1, runs);
        const base2 = runFightSync(stBefore, state.profile, fights[1], 1, runs);
        const useP1 = base1.wins === 0, useP2 = base2.wins === 0;
        const baseScore1 = (useP1 ? base1.wins + base1.lostProgress : base1.wins) / runs;
        const baseScore2 = (useP2 ? base2.wins + base2.lostProgress : base2.wins) / runs;

        const testKeys = [
          'MeleeDamageMulti', 'DamageMulti', 'AttackSpeed', 'DoubleDamageChance',
          'LifeSteal', 'CriticalChance', 'CriticalMulti', 'HealthMulti',
          'HealthRegen', 'BlockChance', 'SkillDamageMulti', 'SkillCooldownMulti',
          'NthAttackDamageMulti', 'ReflectChance', 'RangedDamageMulti'
        ].filter(k => libs.secondaryStatLibrary?.[k]);

        const tasks = testKeys.map(k => {
          const upper = (libs.secondaryStatLibrary[k].UpperRange || 0.2) * 100;
          const rollPct = Math.round(upper * 5) / 10;
          const q = structuredClone(state.profile);
          const w = q.items.Weapon;
          w.secondaryStats = [...(w.secondaryStats || []), { statId: k, value: rollPct }];
          return { cmd: 'substatEval', key: k, rollPct, profile: q, fights, runs };
        });

        const resList = await runWorkerTasks(
          tasks,
          t => {
            const after = calculateStats(t.profile, libs);
            const b1 = runFightSync(after, t.profile, t.fights[0], 1, t.runs);
            const b2 = runFightSync(after, t.profile, t.fights[1], 1, t.runs);
            return { w1: b1.wins, p1: b1.wins + b1.lostProgress, w2: b2.wins, p2: b2.wins + b2.lostProgress, dps: after.realTotalDps || 0, hp: after.totalHealth || 0 };
          },
          (done, total, th) => { out.innerHTML = `<small>Проверено сабстатов: ${done}/${total}${th > 1 ? ` (${th} п.)` : ''}...</small>`; }
        );

        const ranked = tasks.map((t, i) => {
          const r = resList[i];
          const sc1 = ((useP1 && r.w1 === 0) ? r.p1 : r.w1) / runs;
          const sc2 = ((useP2 && r.w2 === 0) ? r.p2 : r.w2) / runs;
          const gain = ((sc1 - baseScore1) * 0.65 + (sc2 - baseScore2) * 0.35) * 100;
          const dpsGain = stBefore.realTotalDps ? ((r.dps - stBefore.realTotalDps) / stBefore.realTotalDps) * 100 : 0;
          return { key: t.key, rollPct: t.rollPct, gain, dpsGain };
        }).sort((a, b) => b.gain - a.gain || b.dpsGain - a.dpsGain);

        out.innerHTML =
          '<table><tr><th>Сабстат (тест. прибавка)</th><th>Прирост кампании</th><th>Сдвиг DPS</th></tr>' +
          ranked.map(x => {
            const cls = x.gain > 0.5 ? 'pos' : x.gain < -0.5 ? 'neg' : 'neu';
            return `<tr><td>${escHtml(STAT_NAMES[x.key] || x.key)} <small>(+${fmt(x.rollPct, 1)}%)</small></td>` +
              `<td class="${cls}">${x.gain >= 0 ? '+' : ''}${fmt(x.gain, 1)} п. п.</td>` +
              `<td>${x.dpsGain >= 0 ? '+' : ''}${fmt(x.dpsGain, 1)}%</td></tr>`;
          }).join('') + '</table>';
      } catch (err) {
        out.innerHTML = `<span class="neg">Ошибка: ${escHtml(err.message)}</span>`;
      } finally {
        btn.disabled = false;
      }
    }

    function renderHistory() {
      const log = state.historyLog || [];
      $('historyBox').innerHTML = log.length
        ? log.map(h => `<div class="petrow"><span><small>${escHtml(h.time)}</small> · <b>${escHtml(h.target)}</b> → ${escHtml(h.verdict)}</span><small>${escHtml(h.delta || '')}</small></div>`).join('')
        : '<small>Проверок в этой сессии ещё не было.</small>';
    }

    function validateFightRow(f) {
      if (!Number.isInteger(f.tier) || !Number.isInteger(f.stage) || f.tier < 1 || f.stage < 1) return false;
      if (f.type === 'main') {
        const a = f.tier - 1, b = f.stage - 1;
        return !!(libs.mainBattleLookup?.[`${a}-${b}`] || libs.mainBattleLibrary?.[`{'AgeIdx': ${a}, 'BattleIdx': ${b}}`]);
      }
      if (f.stage > 10) return false;
      const lvl = (f.tier - 1) * 10 + (f.stage - 1);
      if (f.type === 'potion') {
        const pLib = libs.potionDungeonBattleLibrary || libs.zombieRushDungeonBattleLibrary || libs.zombieDungeonBattleLibrary;
        return pLib ? !!pLib[String(lvl)] : true;
      }
      const map = {
        hammer: libs.hammerThiefDungeonBattleLibrary,
        skill: libs.skillDungeonBattleLibrary,
        egg: libs.eggDungeonBattleLibrary
      };
      return !!map[f.type]?.[String(lvl)];
    }

    function parseStage(str) {
      const m = String(str || '').trim().match(/^(\d+)\s*[-‑–—−:.,/\s]+\s*(\d+)$/);
      return m ? { tier: Number(m[1]), stage: Number(m[2]) } : null;
    }

    function renderFightsSettings() {
      $('f_c1').value = `${state.fights[0].tier}-${state.fights[0].stage}`;
      $('f_c1_diff').value = String(state.fights[0].diff || 0);
      $('f_c2').value = `${state.fights[1].tier}-${state.fights[1].stage}`;
      $('f_c2_diff').value = String(state.fights[1].diff || 0);
      $('f_ham').value = `${state.fights[2].tier}-${state.fights[2].stage}`;
      $('f_skl').value = `${state.fights[3].tier}-${state.fights[3].stage}`;
      $('f_egg').value = `${state.fights[4].tier}-${state.fights[4].stage}`;
      if ($('f_pot')) {
        const potF = state.fights[5] || { key: 'pot', title: 'Зомби-натиск', type: 'potion', role: 'dungeon', tier: 5, stage: 1 };
        $('f_pot').value = `${potF.tier}-${potF.stage}`;
      }
    }

    async function autoDetectStages() {
      const btn = $('autoStagesBtn');
      const statusEl = $('stagesStatus');
      btn.disabled = true;
      $('inlineAutoStages').disabled = true;
      statusEl.textContent = 'Подбираю этапы: Кампания...';
      await new Promise(ok => setTimeout(ok, 0));
      try {
        const st = calculateStats(state.profile, libs);
        const PROBE = 24, PASS = 23;
        const diffCount = libs.mainBattleConfig?.DifficultyScaling?.length || 3;
        const baseStages = [];
        for (const k of Object.keys(libs.mainBattleLibrary || {})) {
          const a = k.match(/'AgeIdx': (\d+)/), b = k.match(/'BattleIdx': (\d+)/);
          if (a && b) baseStages.push([Number(a[1]), Number(b[1])]);
        }
        baseStages.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
        const allMain = [];
        for (let d = 0; d < diffCount; d++) for (const [a, b] of baseStages) allMain.push({ diff: d, ageIdx: a, battleIdx: b });
        let lo = 0, hi = allMain.length - 1, wall = allMain.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1, s = allMain[mid];
          const r = mainBattleWins(st, state.profile, s.ageIdx, s.battleIdx, s.diff, libs, 1, PROBE);
          if ((r?.wins || 0) >= PASS) lo = mid + 1;
          else { wall = mid; hi = mid - 1; }
          await new Promise(ok => setTimeout(ok, 0));
        }
        for (let k = 1; k <= 2 && wall > 0; k++) {
          const prev = allMain[wall - 1];
          const r = mainBattleWins(st, state.profile, prev.ageIdx, prev.battleIdx, prev.diff, libs, 1, PROBE);
          if ((r?.wins || 0) < PASS) wall--; else break;
        }
        const c1 = allMain[wall], c2 = allMain[Math.min(wall + 1, allMain.length - 1)];

        const findDungeonWall = async (type, lib, label) => {
          if (!lib) return { tier: 1, stage: 1 };
          statusEl.textContent = `Подбираю этапы: ${label}...`;
          await new Promise(ok => setTimeout(ok, 0));
          const lvls = Object.keys(lib).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
          let l = 0, h = lvls.length - 1, w = lvls.length - 1;
          while (l <= h) {
            const m = (l + h) >> 1;
            const r = dungeonBattleWins(st, state.profile, type, lvls[m], libs, 1, PROBE);
            if ((r?.wins || 0) >= PASS) l = m + 1; else { w = m; h = m - 1; }
            await new Promise(ok => setTimeout(ok, 0));
          }
          for (let k = 1; k <= 2 && w > 0; k++) {
            const r = dungeonBattleWins(st, state.profile, type, lvls[w - 1], libs, 1, PROBE);
            if ((r?.wins || 0) < PASS) w--; else break;
          }
          const lvl = lvls[w] || 0;
          return { tier: Math.floor(lvl / 10) + 1, stage: (lvl % 10) + 1 };
        };

        const ham = await findDungeonWall('hammer', libs.hammerThiefDungeonBattleLibrary, 'Вор молотов');
        const skl = await findDungeonWall('skill', libs.skillDungeonBattleLibrary, 'Навыки');
        const egg = await findDungeonWall('egg', libs.eggDungeonBattleLibrary, 'Яйца');
        const potBase = state.fights[5] || { key: 'pot', title: 'Зомби-натиск', type: 'potion', role: 'dungeon', tier: 5, stage: 1 };

        state.fights = [
          { ...state.fights[0], tier: c1.ageIdx + 1, stage: c1.battleIdx + 1, diff: c1.diff },
          { ...state.fights[1], tier: c2.ageIdx + 1, stage: c2.battleIdx + 1, diff: c2.diff },
          { ...state.fights[2], ...ham },
          { ...state.fights[3], ...skl },
          { ...state.fights[4], ...egg },
          potBase
        ];
        renderFightsSettings();
        persistState({ dirty: true });
        hide();
        statusEl.textContent = `Найдены рабочие этапы: ${state.fights.filter(isSupportedFight).map(fightLabel).join(' · ')}`;
      } catch (err) {
        statusEl.textContent = 'Ошибка автоподбора: ' + err.message;
      } finally {
        btn.disabled = false;
        $('inlineAutoStages').disabled = false;
      }
    }

    async function updateGameData() {
      const btn = $('updateDbBtn');
      const log = $('dbStatus');
      btn.disabled = true;
      log.textContent = 'Проверяю свежие конфиги 1vcian/fm...';
      try {
        const bases = [
          'https://raw.githubusercontent.com/1vcian/fm/main/public/parsed_configs/',
          'https://cdn.jsdelivr.net/gh/1vcian/fm@main/public/parsed_configs/',
          'https://raw.githubusercontent.com/1vcian/fm/gh-pages/parsed_configs/',
          'https://cdn.jsdelivr.net/gh/1vcian/fm@gh-pages/parsed_configs/'
        ];
        let base = null, versions = null;
        for (const b of bases) {
          try {
            const res = await fetch(b + 'versions.json', { cache: 'no-store' });
            if (res.ok) {
              const v = await res.json();
              if (Array.isArray(v) && v.length) { base = b; versions = v; break; }
            }
          } catch {}
        }
        if (!base) throw new Error('Не удалось связаться с GitHub.');
        versions.sort((a, b) => b.localeCompare(a));
        const latest = versions[0];
        if (latest === state.libsVersion) {
          log.textContent = `У тебя уже последняя база данных (${latest}).`;
          return;
        }
        if (!confirm(`Найдена новая версия данных игры: ${latest} (сейчас ${state.libsVersion}). Загрузить?`)) {
          log.textContent = `Доступна версия ${latest} (отменено).`;
          return;
        }
        const SAFE_FILES = {
          ascensionConfigsLibrary: 'AscensionConfigsLibrary.json', baseConfig: 'BaseConfig.json',
          eggDungeonBattleLibrary: 'EggDungeonBattleLibrary.json', enemyAgeScalingLibrary: 'EnemyAgeScalingLibrary.json',
          enemyLibrary: 'EnemyLibrary.json', hammerThiefDungeonBattleLibrary: 'HammerThiefDungeonBattleLibrary.json',
          itemBalancingConfig: 'ItemBalancingConfig.json', itemBalancingLibrary: 'ItemBalancingLibrary.json',
          mainBattleConfig: 'MainBattleConfig.json', mainBattleLibrary: 'MainBattleLibrary.json',
          mountLibrary: 'MountLibrary.json', mountUpgradeLibrary: 'MountUpgradeLibrary.json',
          petBalancingLibrary: 'PetBalancingLibrary.json', petBaseConfig: 'PetBaseConfig.json',
          petLibrary: 'PetLibrary.json', petUpgradeLibrary: 'PetUpgradeLibrary.json',
          playerSegments: 'PlayerSegments.json',
          projectilesLibrary: 'ProjectilesLibrary.json', secondaryStatLibrary: 'SecondaryStatLibrary.json',
          setsLibrary: 'SetsLibrary.json', skillDungeonBattleLibrary: 'SkillDungeonBattleLibrary.json',
          skillLibrary: 'SkillLibrary.json', skillPassiveLibrary: 'SkillPassiveLibrary.json',
          skinUpgradeLibrary: 'SkinUpgradeLibrary.json', skinsLibrary: 'SkinsLibrary.json',
          weaponLibrary: 'WeaponLibrary.json'
        };
        const ENGINE_CHECK = {
          techNodesLibrary: 'TechNodesLibrary.json',
          playerTechTreeNodeValuesLibrary: 'PlayerTechTreeNodeValuesLibrary.json',
          playerTechTreePositionLibrary: 'PlayerTechTreePositionLibrary.json',
          guildTechTreeUpgradeLibrary: 'GuildTechTreeUpgradeLibrary.json',
          guildTechTreePositionLibrary: 'GuildTechTreePositionLibrary.json'
        };

        log.textContent = `Скачиваю таблицы патча ${latest}...`;
        let updatedCount = 0;
        const patchLibs = {};
        await Promise.all(Object.entries(SAFE_FILES).map(async ([key, file]) => {
          const list = Array.isArray(file) ? file : [file];
          for (const fn of list) {
            try {
              const r = await fetch(`${base}${latest}/${fn}`, { cache: 'no-store' });
              if (r.ok) {
                const data = await r.json();
                if (data && typeof data === 'object') { patchLibs[key] = data; updatedCount++; break; }
              }
            } catch {}
          }
        }));
        if (updatedCount < 10) throw new Error('Слишком мало таблиц загрузилось.');

        const breakingReasons = [];
        const newSubstats = Object.keys(patchLibs.secondaryStatLibrary || {}).filter(k => !KNOWN_ENGINE_STATS.has(k));
        if (newSubstats.length) breakingReasons.push(`новые сабстаты (${newSubstats.join(', ')})`);
        const oldSkills = Object.keys(libs.skillLibrary || {}).sort().join(',');
        const newSkills = Object.keys(patchLibs.skillLibrary || {}).sort().join(',');
        if (patchLibs.skillLibrary && oldSkills !== newSkills) breakingReasons.push('изменились навыки');
        let techChanged = false;
        await Promise.all(Object.entries(ENGINE_CHECK).map(async ([key, file]) => {
          try {
            const r = await fetch(`${base}${latest}/${file}`, { cache: 'no-store' });
            if (r.ok && JSON.stringify(await r.json()) !== JSON.stringify(libs[key])) techChanged = true;
          } catch {}
        }));
        if (techChanged) breakingReasons.push('изменено дерево технологий / клана');

        Object.assign(libs, patchLibs);
        delete libs.mainBattleLookup;
        state.libsVersion = latest;
        state.engineOutdatedReason = breakingReasons.length ? breakingReasons.join(', ') : '';
        await idbSet('custom-libs', { version: latest, libs });
        resetWorkers();
        refreshDropdowns();
        syncFormToTarget();
        checkEngineHealth();
        persistState({ dirty: true });
        hide();
        log.textContent = `✓ База обновлена до ${latest} (${updatedCount} таблиц) и сохранена в память устройства.` +
          (breakingReasons.length ? ` ⚠️ Обнаружены изменения механик (${breakingReasons.join(', ')}).` : '');
      } catch (err) {
        log.textContent = 'Ошибка обновления: ' + err.message;
      } finally {
        btn.disabled = false;
      }
    }

    function loadGistCfg() {
      try { return JSON.parse(localStorage.getItem(GIST_KEY) || '{}'); } catch { return {}; }
    }
    function saveGistCfg(patch = {}) {
      try {
        const prev = loadGistCfg();
        localStorage.setItem(GIST_KEY, JSON.stringify({
          ...prev,
          token: $('gistToken').value.trim(),
          gistId: $('gistId').value.trim(),
          ...patch
        }));
      } catch {}
    }

    function showGistRemoteBanner(msg) {
      const b = $('gistRemoteBanner');
      if (!b) return;
      $('gistRemoteMsg').textContent = msg;
      b.hidden = false;
    }
    function hideGistRemoteBanner() {
      const b = $('gistRemoteBanner');
      if (b) b.hidden = true;
    }

    async function fetchGistRemote(token, gistId) {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const raw = data.files?.['forge-check-state.json']?.content;
      const remote = raw ? JSON.parse(raw) : null;
      const remoteTs = remote?.profileUpdatedAt || remote?.updatedAt || Date.parse(data.updated_at) || 0;
      return { data, remote, remoteTs, updatedAtIso: data.updated_at || '' };
    }

    async function checkGistFreshness() {
      const cfg = loadGistCfg();
      if (!cfg.token || !cfg.gistId) return;
      try {
        const { remote, remoteTs, updatedAtIso } = await fetchGistRemote(cfg.token, cfg.gistId);
        if (!remote?.profile?.items?.Weapon) return;
        const localTs = state.profileUpdatedAt || state.updatedAt || 0;
        const hasSyncedTag = !!cfg.lastSyncedGistUpdatedAt;
        const changedOnOtherDevice = hasSyncedTag && updatedAtIso && updatedAtIso !== cfg.lastSyncedGistUpdatedAt;
        const remoteNewer = !hasSyncedTag && remoteTs > localTs + 5000;
        if (changedOnOtherDevice || remoteNewer) {
          const tStr = fmtTime(Date.parse(updatedAtIso) || remoteTs);
          showGistRemoteBanner(`☁ В Gist найден более свежий профиль (от ${tStr}) — загрузи перед правками, чтобы не перезаписать прогресс.`);
        }
      } catch {}
    }

    async function syncGistPush(opts = {}) {
      saveGistCfg();
      const cfg = loadGistCfg();
      const { token, gistId } = cfg;
      if (!token) { $('gistStatus').textContent = 'Укажи GitHub Token (право: gist).'; return false; }
      $('gistStatus').textContent = opts.auto ? 'Авто-проверка Gist...' : 'Проверяю и отправляю профиль в Gist...';
      try {
        if (gistId) {
          const { remote, remoteTs, updatedAtIso } = await fetchGistRemote(token, gistId);
          const localTs = state.profileUpdatedAt || state.updatedAt || 0;
          const hasSyncedTag = !!cfg.lastSyncedGistUpdatedAt;
          const isConflict = (hasSyncedTag && updatedAtIso && updatedAtIso !== cfg.lastSyncedGistUpdatedAt) ||
            (!hasSyncedTag && remote?.profile?.items?.Weapon && remoteTs > localTs + 5000);
          if (isConflict) {
            const tStr = fmtTime(Date.parse(updatedAtIso) || remoteTs);
            if (opts.auto) {
              showGistRemoteBanner(`⚠ Авто-отправка остановлена: в Gist уже есть изменения с другого устройства (от ${tStr}). Сначала нажми ⬇.`);
              $('gistStatus').className = 'neg';
              $('gistStatus').textContent = `⚠ Авто-отправка остановлена: в Gist более свежий профиль (${tStr}).`;
              return 'conflict';
            }
            const ok = confirm(`⚠ В Gist уже есть изменения с другого устройства (от ${tStr}).\n\nПерезаписать их текущим профилем? Нажми «Отмена», а затем ⬇ в шапке, чтобы сначала загрузить свежий профиль.`);
            if (!ok) {
              showGistRemoteBanner(`☁ В Gist ждут изменения с другого устройства (от ${tStr}).`);
              $('gistStatus').className = 'neu';
              $('gistStatus').textContent = 'Отправка отменена — сначала загрузи свежий профиль кнопкой ⬇.';
              return 'cancelled';
            }
          }
        }

        const body = {
          description: 'Forge Check Sync State',
          public: false,
          files: { 'forge-check-state.json': { content: JSON.stringify(state, null, 2) } }
        };
        const url = gistId ? `https://api.github.com/gists/${encodeURIComponent(gistId)}` : 'https://api.github.com/gists';
        const res = await fetch(url, {
          method: gistId ? 'PATCH' : 'POST',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!gistId && data.id) $('gistId').value = data.id;
        saveGistCfg({ lastSyncedGistUpdatedAt: data.updated_at || new Date().toISOString() });
        hideGistRemoteBanner();
        $('gistStatus').className = 'pos';
        $('gistStatus').textContent = `✓ Отправлено в Gist (${fmtTime(Date.now())}). ID: ${data.id}`;
        return true;
      } catch (err) {
        $('gistStatus').className = 'neg';
        $('gistStatus').textContent = 'Ошибка отправки: ' + err.message;
        return false;
      }
    }

    async function syncGistPull() {
      saveGistCfg();
      const { token, gistId } = loadGistCfg();
      if (!token || !gistId) { $('gistStatus').textContent = 'Укажи Token и Gist ID.'; return false; }
      $('gistStatus').textContent = 'Загружаю из Gist...';
      try {
        const { remote, remoteTs, updatedAtIso } = await fetchGistRemote(token, gistId);
        if (!remote?.profile?.items?.Weapon) throw new Error('Некорректный формат состояния в Gist.');
        state = { ...state, ...remote };
        state.droppedPets = Array.isArray(state.droppedPets) ? state.droppedPets : [];
        state.droppedMounts = Array.isArray(state.droppedMounts) ? state.droppedMounts : [];
        state.profileUpdatedAt = remoteTs || Date.now();
        saveGistCfg({ lastSyncedGistUpdatedAt: updatedAtIso || new Date().toISOString() });
        hideGistRemoteBanner();
        window.__fmSkipAutoPush = true;
        try { persistState({ dirty: false }); } finally { window.__fmSkipAutoPush = false; }
        if ($('priorityMode')) $('priorityMode').value = state.priorityMode || 'campaign';
        renderFightsSettings();
        syncFormToTarget();
        checkEngineHealth();
        hide();
        $('gistStatus').className = 'pos';
        $('gistStatus').textContent = `✓ Загружено из Gist (${fmtTime(Date.now())}).`;
        return true;
      } catch (err) {
        $('gistStatus').className = 'neg';
        $('gistStatus').textContent = 'Ошибка загрузки: ' + err.message;
        return false;
      }
    }

    function diffProfiles(oldP, newP) {
      const notes = [];
      let itemChanges = 0;
      for (const s of Object.keys(SLOTS)) if (JSON.stringify(oldP?.items?.[s]) !== JSON.stringify(newP?.items?.[s])) itemChanges++;
      if (itemChanges) notes.push(`вещей: ${itemChanges}`);
      let techChanges = 0;
      for (const t of ['Forge', 'Power', 'SkillsPetTech', 'Clan']) {
        const a = oldP?.techTree?.[t] || {}, b = newP?.techTree?.[t] || {};
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] || 0) !== (b[k] || 0)) techChanges++;
      }
      if (techChanges) notes.push(`узлов дерева: ${techChanges}`);
      if (JSON.stringify(oldP?.pets?.active) !== JSON.stringify(newP?.pets?.active)) notes.push('петы');
      if (JSON.stringify(oldP?.mount?.active) !== JSON.stringify(newP?.mount?.active)) notes.push('маунт');
      if (JSON.stringify(oldP?.skills) !== JSON.stringify(newP?.skills)) notes.push('навыки');
      if (JSON.stringify(oldP?.misc) !== JSON.stringify(newP?.misc)) notes.push('вознесение/фея');
      return notes.length ? 'Обновлено: ' + notes.join(', ') : 'Совпадает с текущим профилем';
    }

    function applyImportedJson(text, sourceName) {
      try {
        let obj = JSON.parse(String(text || '').trim());
        if (obj?.profile?.items?.Weapon) obj = obj.profile;
        if (!obj?.items?.Weapon) throw new Error('Не найден блок items.Weapon (нужен JSON из ForgeMaster Helper).');
        const summary = diffProfiles(state.profile, obj);
        state.baseProfile = structuredClone(obj);
        state.profile = structuredClone(obj);
        historyStack = [];
        persistState({ dirty: true });
        syncFormToTarget();
        checkEngineHealth();
        $('importStatus').className = 'pos';
        $('importStatus').textContent = `✓ Загружено (${sourceName || 'текст'}, ${fmtTime(Date.now())}): «${obj.name || 'профиль'}». ${summary}.`;
        $('importJson').value = '';
        hide();
      } catch (err) {
        $('importStatus').className = 'neg';
        $('importStatus').textContent = 'Ошибка импорта: ' + err.message;
      }
    }

    function hide() {
      $('panel').hidden = true;
      $('apply').hidden = true;
      $('inlineAutoStages').hidden = true;
      if ($('longTermWarn')) $('longTermWarn').hidden = true;
      candidateProfile = null;
      candidateOnApply = null;
    }

    function commitProfile(next, msg, pushHistory, onAfter) {
      if (pushHistory) historyStack.push(structuredClone(state.profile));
      if (historyStack.length > 25) historyStack.shift();
      state.profile = next;
      if (typeof onAfter === 'function') onAfter();
      candidateProfile = null;
      candidateOnApply = null;
      persistState({ dirty: true });
      syncFormToTarget();
      const panel = $('panel');
      panel.hidden = false;
      panel.dataset.status = 'info';
      $('apply').hidden = true;
      $('inlineAutoStages').hidden = true;
      if ($('longTermWarn')) $('longTermWarn').hidden = true;
      $('verdict').textContent = msg;
      $('reason').textContent = 'Изменения автоматически сохранены в памяти приложения.';
      $('diff').textContent = '';
      $('statsbox').textContent = '';
      $('table').textContent = '';
    }

    async function init() {
      if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
      try {
        const [defStateRes, baseLibsRes, cachedLibs] = await Promise.all([
          fetch('./default-state.json', { cache: 'no-store' }),
          fetch('./libs.json'),
          idbGet('custom-libs')
        ]);
        if (!defStateRes.ok || !baseLibsRes.ok) throw new Error('Не удалось загрузить libs.json / default-state.json.');
        const defState = await defStateRes.json();
        const baseLibs = await baseLibsRes.json();

        state = defState;
        try {
          const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem('fm-forge-check-v3-state') || 'null');
          if (saved?.profile?.items?.Weapon && (saved.updatedAt || 0) >= (defState.updatedAt || 0)) {
            state = { ...defState, ...saved };
          }
        } catch {}
        state.droppedPets = Array.isArray(state.droppedPets) ? state.droppedPets : [];
        state.droppedMounts = Array.isArray(state.droppedMounts) ? state.droppedMounts : [];
        state.historyLog = Array.isArray(state.historyLog) ? state.historyLog : [];
        state.priorityMode = state.priorityMode || 'campaign';

        if (cachedLibs?.libs && cachedLibs.version && cachedLibs.version >= (state.libsVersion || '')) {
          libs = cachedLibs.libs;
          state.libsVersion = cachedLibs.version;
        } else {
          libs = baseLibs;
        }

        $('bootMsg').hidden = true;
        $('appRoot').hidden = false;
        ensureV444Ui();

        const gistCfg = loadGistCfg();
        $('gistToken').value = gistCfg.token || '';
        $('gistId').value = gistCfg.gistId || '';

        refreshDropdowns();
        syncFormToTarget();
        renderFightsSettings();
        refreshHeader();
        checkEngineHealth();
        renderHistory();
        renderAnalyticsStatic();
        if (window.ForgeProfileEditor?.mount) {
          window.ForgeProfileEditor.mount({
            getState: () => state,
            getLibs: () => libs,
            syncPush: syncGistPush,
            syncPull: syncGistPull,
            onChange: () => {
              withScrollLock(() => {
                persistState({ dirty: true });
                syncFormToTarget();
                checkEngineHealth();
                hide();
              });
            },
            pushSnapshot: () => {
              historyStack.push(structuredClone(state.profile));
              if (historyStack.length > 25) historyStack.shift();
              $('undo').hidden = historyStack.length === 0;
            }
          });
        }
        checkGistFreshness();
      } catch (err) {
        $('bootMsg').innerHTML = `<span class="neg">Ошибка запуска: ${escHtml(err.message)}</span>`;
        return;
      }

      document.querySelectorAll('.autoselect').forEach(el => {
        el.addEventListener('focus', () => setTimeout(() => el.select(), 0));
      });

      if ($('gistBannerPullBtn')) $('gistBannerPullBtn').onclick = () => syncGistPull();
      if ($('gistBannerHideBtn')) $('gistBannerHideBtn').onclick = () => hideGistRemoteBanner();
      if ($('priorityMode')) {
        $('priorityMode').onchange = () => {
          state.priorityMode = $('priorityMode').value;
          persistState({ dirty: true });
          hide();
        };
      }
      if ($('ocrItemBtn') && $('ocrItemFile')) {
        $('ocrItemBtn').onclick = () => $('ocrItemFile').click();
        $('ocrItemFile').onchange = e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleScreenshotFile(f);
        };
        document.addEventListener('paste', e => {
          if ($('kind').value !== 'item') return;
          const items = e.clipboardData?.items || [];
          for (const it of items) {
            if (it.type && it.type.startsWith('image/')) {
              const file = it.getAsFile();
              if (file) { e.preventDefault(); handleScreenshotFile(file); break; }
            }
          }
        });
      }

      $('kind').onchange = () => { hide(); syncFormToTarget(); };
      $('stat2').onchange = () => {
        const has = !!$('stat2').value;
        $('roll2box').hidden = !has;
        $('clearStat2Btn').hidden = !has;
        hide();
      };
      $('clearStat2Btn').onclick = () => {
        $('stat2').value = '';
        $('roll2box').hidden = true;
        $('clearStat2Btn').hidden = true;
        hide();
      };
      $('dropPetStat1').onchange = () => { $('dropPetRoll1box').hidden = !$('dropPetStat1').value; };
      $('dropPetStat2').onchange = () => { $('dropPetRoll2box').hidden = !$('dropPetStat2').value; };
      $('dropPetRarity').onchange = () => {
        options('dropPetModel', petModelsForRarity($('dropPetRarity').value));
        $('dropPetLevel').max = String(maxLevelInUpgrade(libs.petUpgradeLibrary, $('dropPetRarity').value));
      };

      $('addDropPetBtn').onclick = () => {
        const rarity = $('dropPetRarity').value;
        const id = Number($('dropPetModel').value) || 0;
        const level = Number($('dropPetLevel').value);
        const maxLvl = maxLevelInUpgrade(libs.petUpgradeLibrary, rarity);
        if (!Number.isInteger(level) || level < 1 || level > maxLvl) { alert(`Уровень от 1 до ${maxLvl}.`); return; }
        const secondaryStats = [];
        const s1 = $('dropPetStat1').value;
        if (s1) {
          const v1 = Number($('dropPetRoll1').value.trim().replace(',', '.'));
          if (!Number.isFinite(v1) || v1 <= 0) { alert('Проверь процент 1-го сабстата.'); return; }
          secondaryStats.push({ statId: s1, value: v1 });
        }
        const s2 = $('dropPetStat2').value;
        if (s2) {
          const v2 = Number($('dropPetRoll2').value.trim().replace(',', '.'));
          if (!Number.isFinite(v2) || v2 <= 0) { alert('Проверь процент 2-го сабстата.'); return; }
          secondaryStats.push({ statId: s2, value: v2 });
        }
        state.droppedPets.push({ rarity, id, level, evolution: 0, secondaryStats });
        persistState({ dirty: true });
        renderDroppedPetsBox();
        syncFormToTarget();
        hide();
      };
      $('clearDropPetsBtn').onclick = () => {
        if (!state.droppedPets.length || !confirm('Очистить скамейку выпавших питомцев?')) return;
        state.droppedPets = [];
        persistState({ dirty: true });
        renderDroppedPetsBox();
        syncFormToTarget();
        hide();
      };

      if ($('dropMountStat1')) $('dropMountStat1').onchange = () => { $('dropMountRoll1box').hidden = !$('dropMountStat1').value; };
      if ($('dropMountStat2')) $('dropMountStat2').onchange = () => { $('dropMountRoll2box').hidden = !$('dropMountStat2').value; };
      if ($('dropMountRarity')) {
        $('dropMountRarity').onchange = () => {
          options('dropMountModel', mountModelsForRarity($('dropMountRarity').value));
          $('dropMountLevel').max = String(maxLevelInUpgrade(libs.mountUpgradeLibrary, $('dropMountRarity').value));
        };
      }
      if ($('addDropMountBtn')) {
        $('addDropMountBtn').onclick = () => {
          const rarity = $('dropMountRarity').value;
          const id = Number($('dropMountModel').value) || 0;
          const level = Number($('dropMountLevel').value);
          const maxLvl = maxLevelInUpgrade(libs.mountUpgradeLibrary, rarity);
          if (!Number.isInteger(level) || level < 1 || level > maxLvl) { alert(`Уровень от 1 до ${maxLvl}.`); return; }
          const secondaryStats = [];
          const s1 = $('dropMountStat1').value;
          if (s1) {
            const v1 = Number($('dropMountRoll1').value.trim().replace(',', '.'));
            if (!Number.isFinite(v1) || v1 <= 0) { alert('Проверь процент 1-го сабстата.'); return; }
            secondaryStats.push({ statId: s1, value: v1 });
          }
          const s2 = $('dropMountStat2').value;
          if (s2) {
            const v2 = Number($('dropMountRoll2').value.trim().replace(',', '.'));
            if (!Number.isFinite(v2) || v2 <= 0) { alert('Проверь процент 2-го сабстата.'); return; }
            secondaryStats.push({ statId: s2, value: v2 });
          }
          state.droppedMounts.push({ rarity, id, level, secondaryStats });
          persistState({ dirty: true });
          renderDroppedMountsBox();
          syncFormToTarget();
          hide();
        };
      }
      if ($('clearDropMountsBtn')) {
        $('clearDropMountsBtn').onclick = () => {
          if (!state.droppedMounts.length || !confirm('Очистить скамейку выпавших маунтов?')) return;
          state.droppedMounts = [];
          persistState({ dirty: true });
          renderDroppedMountsBox();
          syncFormToTarget();
          hide();
        };
      }

      ['Lora', 'Mira', 'Tira'].forEach(fn => {
        const inp = $('fairyLvl' + fn);
        if (!inp) return;
        inp.addEventListener('input', () => {
          inp.dataset.touched = '1';
          ['Lora', 'Mira', 'Tira'].forEach(other => {
            const oInp = $('fairyLvl' + other);
            if (oInp && !oInp.dataset.touched) oInp.value = inp.value;
          });
        });
      });

      $('addExtraSkillSelect').onchange = () => {
        const id = $('addExtraSkillSelect').value;
        if (!id) return;
        state.profile.skills = state.profile.skills || { equipped: [], collection: {}, passives: {} };
        state.profile.skills.passives = { ...(state.profile.skills.passives || {}), [id]: 1 };
        persistState({ dirty: true });
        renderSkillsPoolBox();
      };

      $('runPetsOptBtn').onclick = optimizePets;
      if ($('runMountsOptBtn')) $('runMountsOptBtn').onclick = optimizeMounts;
      if ($('runFairyOptBtn')) $('runFairyOptBtn').onclick = optimizeFairyOnly;
      $('runSkillsOptBtn').onclick = optimizeSkillsAndFairy;
      $('runSubstatRankBtn').onclick = runSubstatRanking;
      $('clearHistoryBtn').onclick = () => { state.historyLog = []; persistState({ dirty: false }); };

      $('form').oninput = e => {
        const id = e.target.id;
        if (
          id === 'kind' || id === 'priorityMode' ||
          id.startsWith('dropPet') || id.startsWith('dropMount') ||
          id === 'petsIncludeActive' || id === 'petsEqualizeLevel' ||
          id === 'mountEqualizeLevel' || id === 'mountsIncludeActive' || id === 'mountsEqualizeLevel' ||
          e.target.closest('#skillsPoolBox') || e.target.closest('#mountsPoolBox') || e.target.closest('#fairyPoolBox')
        ) return;
        hide();
        if (id === 'slot') syncFormToTarget();
        else if (id === 'age') updateModels();
        else if (id === 'mountRarity') {
          updateModels();
          $('level').max = String(maxLevelInUpgrade(libs.mountUpgradeLibrary, $('mountRarity').value));
        }
      };

      $('form').onsubmit = async e => {
        e.preventDefault();
        const kind = $('kind').value;
        if (kind === 'pets') { optimizePets(); return; }
        if (kind === 'mounts') { optimizeMounts(); return; }
        if (kind === 'skills') { optimizeSkillsAndFairy(); return; }
        if (kind === 'fairy') { optimizeFairyOnly(); return; }
        hide();

        const k1 = $('stat').value;
        const cfg1 = libs.secondaryStatLibrary[k1];
        const raw1 = $('roll').value.trim().replace(',', '.');
        const val1 = Number(raw1);
        const level = Number($('level').value);
        const max1 = Math.round((cfg1?.UpperRange || 1) * 10000) / 100;
        const maxLvl = Number($('level').max) || 99;

        const panel = $('panel');
        panel.hidden = false;
        panel.dataset.status = 'info';
        $('table').textContent = '';
        $('diff').textContent = '';
        $('statsbox').textContent = '';
        $('reason').textContent = '';
        if ($('longTermWarn')) $('longTermWarn').hidden = true;

        if (!raw1 || !Number.isFinite(val1) || val1 <= 0 || val1 > max1 || !Number.isInteger(level) || level < 1 || level > maxLvl) {
          $('verdict').textContent = 'Проверь ввод';
          $('reason').textContent = `Процент для «${STAT_NAMES[k1] || k1}» — от 0.1 до ${max1}%. Уровень — от 1 до ${maxLvl}.`;
          return;
        }
        const secondaryStats = [{ statId: k1, value: val1 }];
        const k2 = $('stat2').value;
        if (k2) {
          const cfg2 = libs.secondaryStatLibrary[k2];
          const raw2 = $('roll2').value.trim().replace(',', '.');
          const val2 = Number(raw2);
          const max2 = Math.round((cfg2?.UpperRange || 1) * 10000) / 100;
          if (!raw2 || !Number.isFinite(val2) || val2 <= 0 || val2 > max2) {
            $('verdict').textContent = 'Проверь 2-й сабстат';
            $('reason').textContent = `Допустимый процент для «${STAT_NAMES[k2] || k2}» — от 0.1 до ${max2}%.`;
            return;
          }
          secondaryStats.push({ statId: k2, value: val2 });
        }

        const q = structuredClone(state.profile);
        let target, targetLabel = '';
        if (kind === 'item') {
          const slot = $('slot').value;
          const age = Number($('age').value);
          const prevItem = q.items[slot] || { rarity: 'Common' };
          const idx = slot === 'Weapon' ? Number($('model').value) : validItemIdx(slot, age, prevItem.age === age ? prevItem.idx : undefined);
          q.items[slot] = { ...prevItem, age, level, idx, secondaryStats };
          target = { kind: 'item', slot };
          targetLabel = `${SLOTS[slot]} ур.${level}`;
        } else {
          const rarity = $('mountRarity').value;
          const id = Number($('mountModel').value) || 0;
          const eqMount = $('mountEqualizeLevel').checked;
          const curLvl = state.profile.mount?.active?.level || 1;
          const testLvl = eqMount ? Math.max(level, curLvl) : level;
          q.mount = q.mount || { collection: {}, savedBuilds: [] };
          q.mount.active = { rarity, id, level: testLvl, secondaryStats };
          target = { kind: 'mount' };
          targetLabel = `Маунт ${mountDisplayName(rarity, id)} (${RARITY_RU[rarity] || rarity}) ур.${testLvl}`;
        }

        const controls = [...$('form').elements, $('reset'), $('undo'), $('autoStagesBtn')];
        controls.forEach(x => { if (x) x.disabled = true; });
        const t0 = performance.now();
        try {
          const r = await evaluatePair(state.profile, q, target, (step, th) => {
            $('verdict').textContent = `Проверка · ${step} / 16` + (th > 1 ? ` (${th} п.)` : '');
          });
          const sec = ((performance.now() - t0) / 1000).toFixed(2);
          panel.dataset.status = r.status;
          $('verdict').textContent = r.title;
          $('reason').textContent = r.reason;
          $('inlineAutoStages').hidden = !r.suggestAutoStages;

          const ltEl = $('longTermWarn');
          if (ltEl) {
            if (r.longTermWarning) {
              ltEl.innerHTML = `<b>⚠ Риск в долгую:</b> ${escHtml(r.longTermWarning)}`;
              ltEl.hidden = false;
            } else {
              ltEl.hidden = true;
            }
          }

          const rowsHtml = r.fightMetrics.map(m => {
            const cell = (wr, pr, isZero) => isZero
              ? `0%<br><small>HP врагов ${fmt(pr, 1)}%</small>`
              : (wr < 100 ? `${fmt(wr, 1)}%<br><small>HP ${fmt(pr, 1)}%</small>` : '100%');
            const cls = m.better ? 'pos' : m.worse ? 'neg' : 'neu';
            const mark = m.better ? '▲ ' : m.worse ? '▼ ' : '≈ ';
            const bump = (m.winRateA === 100 && m.winRateB === 100 && nextFightStage(m))
              ? ` <button type="button" class="secondary mini stage-bump" data-key="${escHtml(m.key)}">+1 этап</button>` : '';
            return `<tr><td>${m.label} <small>(${m.roleTag})</small>${bump}</td><td>${cell(m.winRateA, m.progA, m.winsA === 0)}</td><td>${cell(m.winRateB, m.progB, m.winsB === 0)}</td><td class="${cls}">${mark}${m.deltaText}</td></tr>`;
          }).join('');
          $('table').innerHTML = '<tr><th>Бой</th><th>Сейчас</th><th>Замена</th><th>Сдвиг</th></tr>' + rowsHtml;
          bindStageBumpButtons();
          const campScope = r.mixedCampScale ? 'гл. этап, порог 0,5 п.п.' : 'порог 0,5 п.п.';
          $('diff').textContent =
            `Кампания (${campScope}): ${r.camp.mean >= 0 ? '+' : ''}${fmt(100 * r.camp.mean, 2)} ± ${fmt(100 * r.camp.band, 2)} п. п. · ` +
            `Данжи: ${r.dungeons.mean >= 0 ? '+' : ''}${fmt(100 * r.dungeons.mean, 2)} ± ${fmt(100 * r.dungeons.band, 2)} п. п. · ${sec} с`;
          $('statsbox').innerHTML =
            `<span>Урон: <b>${fmtInt(r.before.totalDamage)} → ${fmtInt(r.after.totalDamage)}</b>${fmtDeltaPct(r.before.totalDamage, r.after.totalDamage)}</span>` +
            `<span>DPS: <b>${fmtInt(r.before.realTotalDps)} → ${fmtInt(r.after.realTotalDps)}</b>${fmtDeltaPct(r.before.realTotalDps, r.after.realTotalDps)}</span>` +
            `<span>HP: <b>${fmtInt(r.before.totalHealth)} → ${fmtInt(r.after.totalHealth)}</b>${fmtDeltaPct(r.before.totalHealth, r.after.totalHealth)}</span>` +
            `<span>Отхил/с: <b>${fmtInt(r.before.realTotalHps)} → ${fmtInt(r.after.realTotalHps)}</b>${fmtDeltaPct(r.before.realTotalHps, r.after.realTotalHps)}</span>`;

          candidateProfile = q;
          candidateSummary = targetLabel;
          candidateOnApply = null;
          $('apply').textContent = kind === 'mount' ? 'Я надел этого маунта в игре' : 'Я надел эту вещь в игре';
          $('apply').hidden = false;

          pushHistoryEntry({
            target: targetLabel,
            verdict: r.title,
            delta: `Кампания ${r.camp.mean >= 0 ? '+' : ''}${fmt(100 * r.camp.mean, 1)} п.п., DPS${fmtDeltaPct(r.before.realTotalDps, r.after.realTotalDps)}`
          });
        } catch (err) {
          panel.dataset.status = 'sell';
          $('verdict').textContent = 'Расчёт прерван';
          $('reason').textContent = String(err);
        } finally {
          controls.forEach(x => { if (x) x.disabled = false; });
        }
      };

      $('apply').onclick = () => {
        if (!candidateProfile) return;
        const lbl = candidateSummary;
        const onAfter = candidateOnApply;
        commitProfile(candidateProfile, 'Применено — профиль обновлён', true, onAfter);
        if (lbl) pushHistoryEntry({ target: lbl, verdict: 'Надето', delta: 'сохранено в профиль' });
      };
      $('undo').onclick = () => {
        if (historyStack.length) commitProfile(historyStack.pop(), 'Последняя замена отменена', false);
      };
      $('reset').onclick = () => {
        if (confirm('Вернуть комплект к последнему загруженному базовому экспорту?')) {
          historyStack = [];
          commitProfile(structuredClone(state.baseProfile), 'Базовый комплект восстановлен', false);
        }
      };
      $('fightsSave').onclick = () => {
        const inputs = ['f_c1', 'f_c2', 'f_ham', 'f_skl', 'f_egg', ...($('f_pot') ? ['f_pot'] : [])];
        const potCur = state.fights[5] || { key: 'pot', title: 'Зомби-натиск', type: 'potion', role: 'dungeon', tier: 5, stage: 1 };
        const parsed = [
          { ...state.fights[0], ...parseStage($('f_c1').value), diff: Number($('f_c1_diff').value) },
          { ...state.fights[1], ...parseStage($('f_c2').value), diff: Number($('f_c2_diff').value) },
          { ...state.fights[2], ...parseStage($('f_ham').value) },
          { ...state.fights[3], ...parseStage($('f_skl').value) },
          { ...state.fights[4], ...parseStage($('f_egg').value) },
          ...($('f_pot') ? [{ ...potCur, ...parseStage($('f_pot').value) }] : [])
        ];
        for (let i = 0; i < parsed.length; i++) {
          const f = parsed[i];
          const raw = $(inputs[i]).value;
          if (!f.tier || !f.stage) {
            alert(`Этап «${f.title}»: не удалось распознать «${raw}». Введи два числа через дефис (например: 9-7).`);
            return;
          }
          if (!validateFightRow(f)) {
            alert(`Этап «${f.title}»: этап ${f.tier}-${f.stage} не найден в текущей базе (${state.libsVersion}). Проверь номер или обнови базу игры ниже.`);
            return;
          }
        }
        state.fights = parsed;
        renderFightsSettings();
        persistState({ dirty: true });
        hide();
        $('stagesStatus').textContent = 'Этапы сохранены.';
      };
      $('autoStagesBtn').onclick = autoDetectStages;
      $('inlineAutoStages').onclick = autoDetectStages;
      $('updateDbBtn').onclick = updateGameData;
      $('gistPushBtn').onclick = () => syncGistPush();
      $('gistPullBtn').onclick = () => syncGistPull();
      $('importBtn').onclick = () => applyImportedJson($('importJson').value, 'текст');

      const readJsonFile = file => {
        if (!file) return;
        const fr = new FileReader();
        fr.onload = () => applyImportedJson(fr.result, file.name);
        fr.readAsText(file);
      };
      $('importFile').onchange = e => { readJsonFile(e.target.files?.[0]); e.target.value = ''; };
      const dz = $('dropzone');
      dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
      dz.ondragleave = () => dz.classList.remove('over');
      dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); readJsonFile(e.dataTransfer.files?.[0]); };

      $('exportBtn').onclick = async () => {
        const txt = JSON.stringify(state.profile);
        try { await navigator.clipboard.writeText(txt); alert('Профиль скопирован в буфер обмена.'); }
        catch { $('importJson').value = txt; alert('Профиль выведен в текстовое поле.'); }
      };
      $('downloadJsonBtn').onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(state.profile, null, 2)], { type: 'application/json' }));
        a.download = `fm-profile-${(state.profile.name || 'export').replace(/[^a-zA-Z0-9_-]/g, '')}.json`;
        a.click();
      };
    }

    init();
  })();
