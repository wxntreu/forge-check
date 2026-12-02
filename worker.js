importScripts("./engine.js");
(function workerMain() {
    let libs = null, mainBattleWins = null, dungeonBattleWins = null, calculateStats = null;
    function runFight(stats, p, f, from, to) {
      const r = f.type === 'main'
        ? mainBattleWins(stats, p, f.tier - 1, f.stage - 1, f.diff || 0, libs, from, to)
        : dungeonBattleWins(stats, p, f.type, (f.tier - 1) * 10 + (f.stage - 1), libs, from, to);
      return r || { wins: 0, lostProgress: 0 };
    }
    self.onmessage = e => {
      const d = e.data;
      if (d.cmd === 'init') {
        libs = d.libs;
        const sim = load('utils/BattleSimulator.js');
        const se = load('utils/statEngine.js');
        mainBattleWins = sim.mainBattleWins;
        dungeonBattleWins = sim.dungeonBattleWins;
        calculateStats = se.calculateStats;
        self.postMessage({ cmd: 'ready' });
        return;
      }
      if (d.cmd === 'block') {
        const first = 1 + d.blockSize * d.block;
        const last = first + d.blockSize - 1;
        const res = d.fights.map(f => {
          const a = runFight(d.before, d.p, f, first, last);
          const b = runFight(d.after, d.q, f, first, last);
          return { wa: a.wins, pa: a.wins + a.lostProgress, wb: b.wins, pb: b.wins + b.lostProgress };
        });
        self.postMessage({ cmd: 'taskDone', id: d.id, res });
        return;
      }
      if (d.cmd === 'fastCombo') {
        const st = calculateStats(d.profile, libs);
        const probe = d.probe || 24;
        const r1 = runFight(st, d.profile, d.fights[0], 1, probe);
        const r2 = runFight(st, d.profile, d.fights[1], 1, probe);
        const s1 = (r1.wins + r1.lostProgress) / probe;
        const s2 = (r2.wins + r2.lostProgress) / probe;
        let dungScore = 0;
        if (r1.wins === probe && r2.wins === probe && d.fights.length > 2) {
          let cnt = 0;
          for (let i = 2; i < d.fights.length; i++) {
            const rd = runFight(st, d.profile, d.fights[i], 1, 16);
            dungScore += (rd.wins + rd.lostProgress) / 16;
            cnt++;
          }
          if (cnt) dungScore /= cnt;
        }
        self.postMessage({
          cmd: 'taskDone',
          id: d.id,
          res: { score: (s1 * 0.65 + s2 * 0.35) * 1000 + dungScore * 10, dps: st.realTotalDps || 0, hp: st.totalHealth || 0 }
        });
        return;
      }
      if (d.cmd === 'substatEval') {
        const after = calculateStats(d.profile, libs);
        const runs = d.runs || 128;
        const b1 = runFight(after, d.profile, d.fights[0], 1, runs);
        const b2 = runFight(after, d.profile, d.fights[1], 1, runs);
        self.postMessage({
          cmd: 'taskDone',
          id: d.id,
          res: {
            w1: b1.wins, p1: b1.wins + b1.lostProgress,
            w2: b2.wins, p2: b2.wins + b2.lostProgress,
            dps: after.realTotalDps || 0, hp: after.totalHealth || 0
          }
        });
      }
    };
  })();