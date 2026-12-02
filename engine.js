const factories={"utils/BattleSimulator.js":function(module,exports,require){
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BUFF_SKILLS = void 0;
exports.mountCollider = mountCollider;
exports.simulateBattle = simulateBattle;
exports.simulateBattleMulti = simulateBattleMulti;
exports.mainBattleWins = mainBattleWins;
exports.dungeonBattleWins = dungeonBattleWins;
exports.simulateDungeonBattle = simulateDungeonBattle;
exports.simulateDungeonBattleMulti = simulateDungeonBattleMulti;
exports.simulateMissionBattle = simulateMissionBattle;
exports.simulateMissionBattleMulti = simulateMissionBattleMulti;
exports.calculateWinProbability = calculateWinProbability;
exports.findMaxBeatableStage = findMaxBeatableStage;
exports.findMaxBeatableDungeonStage = findMaxBeatableDungeonStage;
/**
 * BattleSimulator — the page-facing API, now a thin adapter over src/engine.
 *
 * The signatures and result shapes are unchanged (ProgressPrediction, Dungeons, MissionSolo
 * and the visualizer keep working), but every number now comes from the shared tick-accurate
 * engine instead of the old 60 fps approximation. What changed underneath, and why the
 * numbers moved, is documented in docs/combat-model.md; the old simulator's output is frozen
 * in reverseForge/sim_baseline_2026_09_02_09_08.json for comparison.
 *
 * Notable fidelity wins over the old implementation:
 *  - real attack timing (the verified 10 Hz quantisation with breakpoints)
 *  - real geometry: spawns at player.X + 15, move speed 2.0, collisions with attacker
 *    anchoring (melee waves queue up instead of all hitting at once)
 *  - real skill model: 4.0 s initial charge, cooldown from effect end, per-skill hardcoded
 *    areas/timings, buffs that raise max HP without healing per tick, the activation Hp grant
 *  - real enemy scaling: AgeScaling * difficulty multiplier (src/engine/enemies.ts), no cancelling magic numbers
 *  - Monte Carlo runs are seeded (1..N), so the same inputs give the same win rate
 */
const rng_1 = require("engine/rng.js");
const engine_1 = require("engine/index.js");
__exportStar(require("utils/BattleHelper.js"), exports);
/** Kept for import compatibility; the engine derives buffs from its own skill table. */
exports.BUFF_SKILLS = [...engine_1.BUFF_SKILL_TYPES];
/**
 * The equipped mount's collider (BattleModelExtensions.UpdateMount, 0x77E96EC, run by UpdatePlayer
 * in main battles and dungeons): Radius = ColliderRadius, CenterOfMass and UnitOffSet from the
 * MountLibrary row. Without a mount the unit keeps the defaults (radius 0.35, COM (0, 0.45),
 * UnitOffSet (0, 0)). The radius is part of every range check, so a bigger mount reaches (and is
 * reached) further; UnitOffSet only moves the muzzle of ranged shots (ExecuteAttack 0x77F58C8).
 * PvP (PvpCombatScene.SetupPlayer 0x7852A88) and missions never call UpdateMount.
 */
function mountCollider(profile, libs) {
    const active = profile?.mount?.active;
    if (!active || !libs.mountLibrary)
        return null;
    const row = libs.mountLibrary[`{'Rarity': '${active.rarity}', 'Id': ${active.id}}`];
    if (!row || typeof row.ColliderRadius !== 'number')
        return null;
    return {
        radius: row.ColliderRadius,
        centerOfMass: { x: row.CenterOfMass?.X ?? 0, y: row.CenterOfMass?.Y ?? 0.45 },
        unitOffset: { x: row.UnitOffset?.X ?? 0, y: row.UnitOffset?.Y ?? 0 },
    };
}
function buildScene(playerStats, profile, libs, seed, debugConfig, context, mode = 'main') {
    const mgr = new engine_1.SkillManager(debugConfig?.skillStartupTimer);
    const scene = new engine_1.CombatScene({ seed, skillSystem: (s) => mgr.execute(s) });
    const isMission = mode === 'mission';
    // SetupPlayers groups participants by the combat (skinned) weapon row's IsRanged (0x780EEA4).
    const defaultPos = isMission ? (0, engine_1.missionSoloPlayerPosition)(!!(playerStats.combatIsRanged ?? playerStats.isRangedWeapon)) : { x: 0, y: 0 };
    const spec = (0, engine_1.playerUnitSpec)(playerStats, {
        x: debugConfig?.playerStartPos ?? defaultPos.x,
        y: defaultPos.y,
    }, context);
    if (isMission) {
        // SetupPlayerGroup gives every mission participant radius 0.5 and never runs UpdateMount.
        spec.radius = engine_1.MISSION_PLAYER_RADIUS;
    }
    else {
        const mount = mountCollider(profile, libs);
        if (mount) {
            spec.radius = mount.radius;
            spec.centerOfMass = mount.centerOfMass;
            spec.unitOffset = mount.unitOffset;
        }
    }
    if (debugConfig?.playerSpeed !== undefined)
        spec.stats.moveSpeed = debugConfig.playerSpeed;
    if (debugConfig?.playerRangeMultiplier)
        spec.attackRange *= debugConfig.playerRangeMultiplier;
    const player = scene.addUnit(spec);
    // Mission participants carry no skills (MissionParticipantModel has none and SetupPlayers
    // adds none): the skills' passive stats are in the profile, their actives never fire.
    if (!isMission && profile?.skills?.equipped?.length && libs.skillLibrary) {
        for (const sk of (0, engine_1.skillSpecs)(playerStats, profile.skills.equipped, libs.skillLibrary)) {
            mgr.addSkill(sk);
        }
    }
    return { scene, player, mgr };
}
function applyEnemyDebug(waves, debugConfig) {
    if (debugConfig?.enemySpeed === undefined)
        return waves;
    return waves.map((w) => w.map((e) => ({ ...e, stats: { ...e.stats, moveSpeed: debugConfig.enemySpeed } })));
}
// ---------------------------------------------------------------------------------------------
// Result assembly (the shape every page reads)
// ---------------------------------------------------------------------------------------------
function waveResults(waves, lite, playerMaxHp) {
    return waves.map((wave, i) => {
        const log = lite.waveLog[i];
        const groups = {};
        let totalHp = 0;
        let totalDps = 0;
        for (const e of wave) {
            const id = Number(String(e.tag ?? '0').split(':')[1] ?? 0);
            const key = `${id}-${e.stats.dmg}`;
            if (!groups[key]) {
                groups[key] = { id, count: 0, damagePerHit: e.stats.dmg ?? 0, isRanged: !!e.projectile || e.attackRange > 1 };
            }
            groups[key].count++;
            totalHp += e.stats.hpMax ?? 0;
            totalDps += (e.stats.dmg ?? 0) / (e.attackDuration || 1.5);
        }
        return {
            waveIndex: i,
            enemies: Object.values(groups),
            totalEnemyHp: totalHp,
            totalEnemyDps: totalDps,
            playerHealthBeforeWave: log?.playerHpBefore ?? (i === 0 ? playerMaxHp : 0),
            playerHealthAfterWave: log?.playerHpAfter ?? 0,
            survived: log?.survived ?? false,
            timeToComplete: log && log.endTick > log.startTick ? (log.endTick - log.startTick) / 10 : 0,
        };
    });
}
function playerStatsBlock(agg) {
    const a = agg;
    return {
        effectiveDps: a.realTotalDps ?? a.averageTotalDps ?? a.weaponDps ?? 0,
        effectiveHp: a.totalHealth ?? 0,
        healingPerSecond: a.realTotalHps ?? 0,
        damagePerHit: a.totalDamage ?? 0,
    };
}
function runOnce(playerStats, profile, libs, waves, seed, debugConfig, maxTicks, context, mode = 'main') {
    const { scene, player, mgr } = buildScene(playerStats, profile, libs, seed, debugConfig, context, mode);
    // Dungeon models spawn the first wave in SetupBattle and each next wave on the Update after
    // the previous one is seen cleared: no wave timer (NormalDungeonBattleModel 0x7802ADC/0x78031E0,
    // HammerThiefDungeonBattleModel 0x78022E4).
    const delays = mode === 'main' ? {} : { initialDelay: 0, interWaveDelay: 0 };
    const runner = new engine_1.WaveRunner(scene, player, applyEnemyDebug(waves, debugConfig), { spawnDistance: debugConfig?.enemySpawnDistance ?? 15, maxTicks, ...delays }, mgr);
    const lite = runner.run();
    return {
        victory: lite.victory,
        ticks: lite.ticks,
        playerHp: lite.playerHp,
        waves: waveResults(waves, lite, player.stats.hpMax),
        progress: lite.enemyProgress,
    };
}
function toResult(agg, outcomes, extra) {
    const wins = outcomes.filter((o) => o.victory).length;
    const representative = outcomes.find((o) => o.victory) ?? outcomes[0];
    const losses = outcomes.filter((o) => !o.victory);
    return {
        difficultyIdx: 0,
        ...extra,
        waves: representative.waves,
        victory: representative.victory,
        winProbability: (wins / outcomes.length) * 100,
        totalRuns: outcomes.length,
        lossProgress: losses.length ? losses.reduce((s, o) => s + (o.progress ?? 0), 0) / losses.length : undefined,
        playerHealthRemaining: representative.playerHp,
        totalTime: representative.ticks / 10,
        totalEnemyHp: representative.waves.reduce((s, w) => s + w.totalEnemyHp, 0),
        totalEnemyDps: representative.waves[0]?.totalEnemyDps ?? 0,
        playerStats: playerStatsBlock(agg),
    };
}
// ---------------------------------------------------------------------------------------------
// Wave builders per mode
// ---------------------------------------------------------------------------------------------
function mainWaves(ageIdx, battleIdx, difficultyIdx, libs) {
    const battleConfig = libs.mainBattleLookup?.[`${ageIdx}-${battleIdx}`] ??
        libs.mainBattleLibrary?.[`{'AgeIdx': ${ageIdx}, 'BattleIdx': ${battleIdx}}`];
    const ageScaling = libs.enemyAgeScalingLibrary?.[String(ageIdx)];
    if (!battleConfig || !ageScaling)
        return null;
    const enemyLibs = {
        enemyLibrary: libs.enemyLibrary,
        weaponLibrary: libs.weaponLibrary,
        projectilesLibrary: libs.projectilesLibrary,
        itemBalancingConfig: libs.itemBalancingConfig,
    };
    const rawWaves = battleConfig.Waves?.length ? battleConfig.Waves : [battleConfig];
    return rawWaves.map((w) => (0, engine_1.mainBattleWaveSpecs)(w, ageScaling, difficultyIdx, libs.mainBattleConfig, enemyLibs));
}
function dungeonLibraryFor(type, libs) {
    switch (type) {
        case 'hammer':
            return libs.hammerThiefDungeonBattleLibrary;
        case 'skill':
            return libs.skillDungeonBattleLibrary;
        case 'egg':
            return libs.eggDungeonBattleLibrary;
        case 'potion':
            return libs.potionDungeonBattleLibrary;
    }
}
// ---------------------------------------------------------------------------------------------
// Public API — signatures unchanged
// ---------------------------------------------------------------------------------------------
const DEFAULT_MAX_TICKS = 6000;
function simulateBattle(playerStats, profile, ageIdx, battleIdx, difficultyMode = 0, libs, debugConfig) {
    return simulateBattleMulti(playerStats, profile, ageIdx, battleIdx, difficultyMode, libs, 1, debugConfig);
}
function simulateBattleMulti(playerStats, profile, ageIdx, battleIdx, difficultyMode = 0, libs, runs = 0, debugConfig) {
    const waves = mainWaves(ageIdx, battleIdx, difficultyMode, libs);
    if (!waves)
        return null;
    const n = runs > 0 ? runs : 100;
    const outcomes = [];
    for (let seed = 1; seed <= n; seed++) {
        outcomes.push(runOnce(playerStats, profile, libs, waves, (0, rng_1.runSeed)(seed), debugConfig, DEFAULT_MAX_TICKS, 'main'));
    }
    return toResult(playerStats, outcomes, { ageIdx, battleIdx, difficultyIdx: difficultyMode });
}
/**
 * Wins of the main battle over the seeds seedFrom..seedTo (inclusive), the same runs
 * simulateBattleMulti makes: lets a caller split one measurement's seeds across threads. Also the
 * sum, over the lost runs, of the share of the battle's enemy HP removed (WaveRunner
 * enemyProgress), so a caller can average it over all the lost runs.
 */
function mainBattleWins(playerStats, profile, ageIdx, battleIdx, difficultyMode, libs, seedFrom, seedTo, debugConfig) {
    const waves = mainWaves(ageIdx, battleIdx, difficultyMode, libs);
    if (!waves)
        return null;
    let wins = 0, lostProgress = 0;
    for (let seed = seedFrom; seed <= seedTo; seed++) {
        const r = runOnce(playerStats, profile, libs, waves, (0, rng_1.runSeed)(seed), debugConfig, DEFAULT_MAX_TICKS, 'main');
        if (r.victory)
            wins++;
        else
            lostProgress += r.progress ?? 0;
    }
    return { wins, lostProgress };
}
/** mainBattleWins for a dungeon level: the same runs simulateDungeonBattleMulti makes. */
function dungeonBattleWins(playerStats, profile, dungeonType, level, libs, seedFrom, seedTo, debugConfig) {
    const row = dungeonLibraryFor(dungeonType, libs)?.[String(level)];
    if (!row)
        return null;
    const waves = (0, engine_1.dungeonWaveSpecs)(row, {
        enemyLibrary: libs.enemyLibrary,
        weaponLibrary: libs.weaponLibrary,
        projectilesLibrary: libs.projectilesLibrary,
        itemBalancingConfig: libs.itemBalancingConfig,
    });
    let wins = 0, lostProgress = 0;
    for (let seed = seedFrom; seed <= seedTo; seed++) {
        const r = runOnce(playerStats, profile, libs, waves, (0, rng_1.runSeed)(seed), debugConfig, DEFAULT_MAX_TICKS, `dungeon:${dungeonType}`, 'dungeon');
        if (r.victory)
            wins++;
        else
            lostProgress += r.progress ?? 0;
    }
    return { wins, lostProgress };
}
function simulateDungeonBattle(playerStats, profile, dungeonType, level, libs, debugConfig) {
    return simulateDungeonBattleMulti(playerStats, profile, dungeonType, level, libs, 1, debugConfig);
}
function simulateDungeonBattleMulti(playerStats, profile, dungeonType, level, libs, runs = 100, debugConfig) {
    const library = dungeonLibraryFor(dungeonType, libs);
    const row = library?.[String(level)];
    if (!row)
        return null;
    const waves = (0, engine_1.dungeonWaveSpecs)(row, {
        enemyLibrary: libs.enemyLibrary,
        weaponLibrary: libs.weaponLibrary,
        projectilesLibrary: libs.projectilesLibrary,
        itemBalancingConfig: libs.itemBalancingConfig,
    });
    const n = runs > 0 ? runs : 100;
    const outcomes = [];
    for (let seed = 1; seed <= n; seed++) {
        outcomes.push(runOnce(playerStats, profile, libs, waves, (0, rng_1.runSeed)(seed), debugConfig, DEFAULT_MAX_TICKS, `dungeon:${dungeonType}`, 'dungeon'));
    }
    return toResult(playerStats, outcomes, { dungeonType, dungeonLevel: level, difficultyIdx: 0 });
}
function simulateMissionBattle(playerStats, profile, mission, level, libs, debugConfig) {
    return simulateMissionBattleMulti(playerStats, profile, mission, level, libs, 1, debugConfig);
}
function simulateMissionBattleMulti(playerStats, profile, mission, level, libs, runs = 100, debugConfig) {
    // The level scaling (MissionDifficultyMultiplier.json, or MissionBaseConfig.HealthAndDamageLevelMultiplier
    // on older configs) and MissionBaseConfig's timer: no result until they load.
    const levelScaling = (0, engine_1.resolveMissionLevelScaling)(libs.missionBaseConfig, libs.missionDifficultyMultiplier);
    const timerSeconds = libs.missionBaseConfig?.MissionBattleMatchTimerSeconds;
    if (!mission || levelScaling === null || typeof timerSeconds !== 'number')
        return null;
    // MissionCombatScene.BattleTimer = MissionBattleMatchTimerSeconds, minus dt before each frame;
    // at <= 0 the mission is LOST (Update 0x780DE54): 180 s in 2026_10_08_09_03 -> 1800 frames.
    const maxTicks = (0, engine_1.timerFrames)(timerSeconds);
    const enemyLibs = {
        enemyLibrary: libs.enemyLibrary,
        weaponLibrary: libs.weaponLibrary,
        projectilesLibrary: libs.projectilesLibrary,
        itemBalancingConfig: libs.itemBalancingConfig,
    };
    const n = runs > 0 ? runs : 100;
    const outcomes = [];
    for (let seed = 1; seed <= n; seed++) {
        // Enemy items come from their own RandomPCG built from the battle seed, like the game's
        // RandomPCG.CreateFromSeed in SetupEnemies; the combat RNG is untouched by them.
        const { scene, player, mgr } = buildScene(playerStats, profile, libs, (0, rng_1.runSeed)(seed), debugConfig, 'mission', 'mission');
        const wave = (0, engine_1.missionWaveSpecs)(mission, level, levelScaling, enemyLibs, (0, rng_1.runSeed)(seed));
        const runner = new engine_1.WaveRunner(scene, player, applyEnemyDebug([wave], debugConfig), {
            absoluteBaseX: debugConfig?.enemySpawnDistance ?? engine_1.MISSION_ENEMY_BASE_X,
            initialDelay: 0,
            interWaveDelay: 0,
            maxTicks,
        }, mgr);
        const lite = runner.run();
        outcomes.push({
            victory: lite.victory,
            ticks: lite.ticks,
            playerHp: lite.playerHp,
            waves: waveResults([wave], lite, player.stats.hpMax),
            progress: lite.enemyProgress,
        });
    }
    // battleIdx carries the MissionId: the visualizer modal looks the mission row up again
    // by this value, so omitting it made the modal always render mission 0's loadout.
    return toResult(playerStats, outcomes, { difficultyIdx: level, battleIdx: mission.MissionId });
}
function calculateWinProbability(playerStats, profile, ageIdx, battleIdx, difficultyMode = 0, libs, simulations = 100) {
    const res = simulateBattleMulti(playerStats, profile, ageIdx, battleIdx, difficultyMode, libs, simulations);
    return res ? res.winProbability : 0;
}
function findMaxBeatableStage(playerStats, libs, _minWinProbability = 50, difficultyMode = 0) {
    const stages = Object.keys(libs.mainBattleLibrary)
        .map((key) => {
        const age = key.match(/'AgeIdx': (\d+)/);
        const battle = key.match(/'BattleIdx': (\d+)/);
        return { ageIdx: age ? parseInt(age[1]) : 0, battleIdx: battle ? parseInt(battle[1]) : 0 };
    })
        .sort((a, b) => (b.ageIdx !== a.ageIdx ? b.ageIdx - a.ageIdx : b.battleIdx - a.battleIdx));
    for (const stage of stages) {
        const result = simulateBattle(playerStats, null, stage.ageIdx, stage.battleIdx, difficultyMode, libs);
        if (result?.victory)
            return stage;
    }
    return null;
}
function findMaxBeatableDungeonStage(playerStats, profile, libs, dungeonType) {
    const library = dungeonLibraryFor(dungeonType, libs);
    if (!library)
        return -1;
    const levels = Object.keys(library)
        .map((k) => parseInt(k))
        .sort((a, b) => b - a);
    for (const lvl of levels) {
        const result = simulateDungeonBattle(playerStats, profile, dungeonType, lvl, libs);
        if (result?.victory)
            return lvl;
    }
    return -1;
}

},"engine/rng.js":function(module,exports,require){
"use strict";
/**
 * RandomPCG — the game's PRNG (Metaplay RandomPCG, PCG-XSH-RR 64/32).
 *
 * One instance drives a whole battle (AttacksSystem._random, seeded with the battle seed),
 * and every roll in combat consumes exactly one NextF64. The engine reproduces the stream so
 * a seeded simulation is bit-reproducible run to run.
 *
 * The game compares rolls as FD6 (micro-units, truncated), not as floats:
 * `FD6(NextF64()) <= chance` — so the helpers below compare integer micro values, which
 * keeps boundary behaviour (chance 0, chance 1, tiny chances) identical to the binary.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RandomPCG = void 0;
exports.runSeed = runSeed;
const MULT = 6364136223846793005n;
const INC = 1442695040888963407n;
const MASK64 = (1n << 64n) - 1n;
class RandomPCG {
    state;
    constructor(seed) {
        // ctor(ulong) 0x72CB814 / CreateFromSeed 0x72CB9CC: state = seed * MULT + 0x1A08EE1184BA6D32,
        // which is INC * MULT + INC: the standard PCG seeding collapsed to one step.
        const s = BigInt(seed) & MASK64;
        this.state = (s * MULT + ((INC * MULT + INC) & MASK64)) & MASK64;
    }
    /**
     * NextUInt (0x72CBA4C) / NextF64 (0x72CBEAC): the rotation is assembled with ADD, not OR
     * (`lsr w12, w10, w13; lsl w10, w10, -w13; add w0, w10, w12`). For rot != 0 the two halves
     * do not overlap and ADD equals OR; for rot == 0 both shifts are 0 and the output is
     * 2 * xorshifted mod 2^32, which is what the game returns on 1 draw in 32.
     */
    nextUInt32() {
        const old = this.state;
        this.state = (old * MULT + INC) & MASK64;
        const xorshifted = Number(((old >> 18n) ^ old) >> 27n & 0xffffffffn);
        const rot = Number(old >> 59n);
        return ((xorshifted >>> rot) + ((xorshifted << ((32 - rot) & 31)) >>> 0)) >>> 0;
    }
    /** Uniform [0,1), 32 bits of entropy — matches the game's NextF64 as used in combat. */
    nextF64() {
        return this.nextUInt32() / 4294967296;
    }
    /** `FD6(roll) <= chance`, the comparator used by dodge, block, reflect and double attack. */
    rollLE(chance) {
        return Math.floor(this.nextF64() * 1e6) <= Math.round(chance * 1e6);
    }
    /** `FD6(roll) < chance`, strict — used only by the crit roll. */
    rollLT(chance) {
        return Math.floor(this.nextF64() * 1e6) < Math.round(chance * 1e6);
    }
}
exports.RandomPCG = RandomPCG;
/**
 * The seed of the i-th run of a multi-run simulation (i = 1, 2, ...): splitmix64(i), a well
 * spread 64-bit value. Seeding RandomPCG with i itself is exact but statistically poor: the
 * game's seeding (state = seed x MULT + constant) puts small consecutive seeds in correlated
 * states, and measured over the same duel the mean of seeds 1..100 came out 50% above the mean
 * of later seeds. A replay of a real battle passes its own seed straight to RandomPCG instead.
 */
function runSeed(i) {
    let z = (BigInt(i) * 0x9e3779b97f4a7c15n) & MASK64;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
    return z ^ (z >> 31n);
}

},"engine/index.js":function(module,exports,require){
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RandomPCG = exports.DT = exports.CombatScene = void 0;
/**
 * The shared combat engine. One tick-accurate core (docs/combat-model.md); main battle,
 * dungeons, missions and PvP are spawn-and-stop adapters on top of it.
 */
var scene_1 = require("engine/scene.js");
Object.defineProperty(exports, "CombatScene", { enumerable: true, get: function () { return scene_1.CombatScene; } });
Object.defineProperty(exports, "DT", { enumerable: true, get: function () { return scene_1.DT; } });
var rng_1 = require("engine/rng.js");
Object.defineProperty(exports, "RandomPCG", { enumerable: true, get: function () { return rng_1.RandomPCG; } });
__exportStar(require("engine/types.js"), exports);
__exportStar(require("engine/modes.js"), exports);
__exportStar(require("engine/skills.js"), exports);
__exportStar(require("engine/skillYield.js"), exports);
__exportStar(require("engine/mapStats.js"), exports);
__exportStar(require("engine/enemies.js"), exports);
__exportStar(require("engine/visualSnapshot.js"), exports);
__exportStar(require("engine/dummyRun.js"), exports);

},"engine/scene.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CombatScene = exports.fd6MicroFromF64 = exports.GRAVITY_Y = exports.DT = void 0;
exports.ballisticDirection = ballisticDirection;
/**
 * CombatScene — one tick of Forge Master combat, faithful to the 2.9.0 binary.
 *
 * The tick order, the range check, the collision weights, the roll order and the state
 * machine all come from disassembly; sources and the few deliberate deviations are in
 * docs/combat-model.md. CombatScene is mode-agnostic: main battle, dungeons, missions and
 * PvP differ only in how units are spawned and when the loop stops, which belongs to the
 * adapters, not here.
 */
const rng_1 = require("engine/rng.js");
const constants_1 = require("utils/constants.js");
Object.defineProperty(exports, "fd6MicroFromF64", { enumerable: true, get: function () { return constants_1.fd6MicroFromF64; } });
const types_1 = require("engine/types.js");
/** The real tick length: floor(2^32/10)/2^32 seconds. Used for all continuous integration. */
exports.DT = constants_1.SIM_DT_RAW / 4294967296;
exports.GRAVITY_Y = -9.81;
const Y_BOUND = 4;
/** Collision push weight of a unit whose target is in range (attackers are anchored). */
const ANCHOR_WEIGHT = 1000;
const len = (x, y) => Math.sqrt(x * x + y * y);
class CombatScene {
    rng;
    units = [];
    projectiles = [];
    areaProjectiles = [];
    /** Events of the current tick, always populated; `events` accumulates iff keepEvents. */
    tickEvents = [];
    events = [];
    tickCount = 0;
    /**
     * Entities._entityId (+0x10): one counter shared by AddUnit, AddProjectile and
     * AddSkillMetaEntity, never initialised by the Entities ctor (0x77ECD00), so the first
     * entity of a scene is id 0. Every mode adds its player first (MainBattleModel.SetupBattle,
     * the dungeon SetupBattles, MissionCombatScene.SetupPlayers before SetupEnemies,
     * PvpCombatScene.Init with the ally first), so id 0 is the ally player.
     */
    nextId = 0;
    regenDivisor;
    skillSystem;
    keepEvents;
    constructor(cfg) {
        this.rng = new rng_1.RandomPCG(cfg.seed);
        this.regenDivisor = cfg.secondsToFullyRegenerate ?? 1.0;
        this.skillSystem = cfg.skillSystem;
        this.keepEvents = cfg.keepEvents ?? false;
    }
    addUnit(spec) {
        const unit = {
            id: this.nextId++,
            isAlly: spec.isAlly,
            isPlayer: spec.isPlayer ?? false,
            pos: { ...spec.pos },
            com: spec.centerOfMass ? { ...spec.centerOfMass } : { x: 0, y: 0.45 },
            unitOffset: spec.unitOffset ? { ...spec.unitOffset } : { x: 0, y: 0 },
            vel: { x: 0, y: 0 },
            radius: spec.radius ?? 0.35,
            attackRange: spec.attackRange,
            windupMicro: (0, constants_1.fd6MicroFromF64)(spec.windupTime),
            durationMicro: (0, constants_1.fd6MicroFromF64)(spec.attackDuration),
            timerMicro: 0,
            state: 'idle',
            doubleAttack: false,
            attackCount: 0,
            nthAttackInterval: spec.nthAttackInterval ?? 0,
            sign: spec.isAlly ? 1 : -1,
            hp: spec.hp ?? spec.stats.hpMax ?? 0,
            stats: { ...(0, types_1.defaultStats)(), ...spec.stats },
            baseDmg: spec.stats.dmg ?? 0,
            baseHpMax: spec.stats.hpMax ?? 0,
            baseHpMaxNoMulti: spec.stats.hpMaxNoMulti ?? 0,
            isSummon: spec.isSummon ?? false,
            destroyTimer: spec.destroyAfter,
            projectile: spec.projectile,
            targetId: -1,
            targetInRange: false,
            // CreateUnit (0x77EA044) never writes LookDirection: it is (0, 0) until the unit's first
            // targeting pass, so a unit stands still on the frame it spawns (MoveToTarget runs first).
            lookDir: { x: 0, y: 0 },
            solid: spec.solid ?? true,
            targetable: spec.targetable ?? true,
            killed: false,
            destroyed: false,
            tag: spec.tag,
            weaponSpriteKey: spec.weaponSpriteKey,
            cosmeticKeys: spec.cosmeticKeys,
            skillId: spec.skillId,
            testDummy: spec.testDummy,
        };
        this.units.push(unit);
        return unit;
    }
    /** timer/pulseTimer may start NEGATIVE: that is how the game encodes start delays. */
    addAreaProjectile(a) {
        const area = { timer: 0, pulseTimer: 0, ...a, id: this.nextId++, destroyed: false, spawnTick: this.tickCount };
        this.areaProjectiles.push(area);
        return area;
    }
    alive(isAlly) {
        return this.units.filter((u) => u.isAlly === isAlly && !u.destroyed && !u.killed);
    }
    getUnit(id) {
        return this.units.find((u) => u.id === id && !u.destroyed);
    }
    /** One full tick, in the binary's order (CombatScene.NextFrame, 0x7737AE4). */
    tick() {
        this.tickCount++;
        this.sweepDestroyed();
        this.tickEvents = [];
        this.skillSystem?.(this);
        // 3. movement decision from the PREVIOUS tick's targeting (MoveToTargetSystem).
        for (const u of this.units) {
            if (u.destroyed)
                continue;
            if (u.targetInRange) {
                u.vel.x = 0;
                u.vel.y = 0;
            }
            else {
                u.vel.x = u.lookDir.x * u.stats.moveSpeed;
                u.vel.y = u.lookDir.y * u.stats.moveSpeed;
            }
        }
        this.projectilePhysics();
        this.unitPhysics();
        // 6. attacks
        this.handleProjectileImpacts();
        this.handleAreaProjectiles();
        this.handleUnits();
        // No sweep here: the game removes killed/destroyed entities only at the START of the next
        // NextFrame (0x77EC06C), so a unit killed this tick is still in the table for the PvP skill
        // activations that follow the tick (enemy center, Arrows/Shurikens target list).
    }
    // ------------------------------------------------------------------ physics
    projectilePhysics() {
        for (const p of this.projectiles) {
            if (p.destroyed)
                continue;
            if (p.gravity)
                p.vel.y += exports.GRAVITY_Y * exports.DT;
            p.pos.x += p.vel.x * exports.DT;
            p.pos.y += p.vel.y * exports.DT;
            for (const u of this.units) {
                if (u.destroyed || !u.targetable || u.isAlly === p.isAllied)
                    continue;
                const cx = u.pos.x + u.com.x;
                const cy = u.pos.y + u.com.y;
                const dx = p.pos.x - cx;
                const dy = p.pos.y - cy;
                const d = len(dx, dy);
                const hitR = p.radius + u.radius;
                if (d < hitR) {
                    if (p.collidedWith < 0)
                        p.collidedWith = u.id; // first hit wins
                    continue;
                }
                // Swept test so a fast projectile cannot tunnel through a body in one tick
                // (0x77427C4): segment from rel to rel + v'·dt vs the combined radius.
                if (p.speed * exports.DT > d) {
                    const vy = p.gravity ? p.vel.y + exports.GRAVITY_Y * exports.DT : p.vel.y;
                    const nx = dx + p.vel.x * exports.DT;
                    const ny = dy + vy * exports.DT;
                    const cross = dx * ny - dy * nx;
                    const seg2 = (dx - nx) * (dx - nx) + (dy - ny) * (dy - ny);
                    if (cross * cross <= hitR * hitR * seg2 && p.collidedWith < 0) {
                        p.collidedWith = u.id;
                    }
                }
            }
        }
    }
    /**
     * HandleUnitPhysics (0x77F759C, build 2026_10_08_09_03). For each unit A in table order:
     * integrate A (pos += vel*dt), then resolve A against EVERY other unit B (full inner loop,
     * so each pair is visited from both sides, and B may or may not have moved yet this tick):
     *   overlap when |(A.pos+A.com) - (B.pos+B.com)| < A.r + B.r, and only if both are solid;
     *   push along the normal with weights 1000:1 for a unit whose target is in range
     *   (A moves by wB/(wA+wB) of the overlap, B by wA/(wA+wB)), clamp both Y to [-4, 4],
     *   and zero A's velocity when A is not attacking but B is.
     * Integration and resolution are interleaved; that order is what produces the melee queue.
     */
    unitPhysics() {
        const units = this.units;
        for (let i = 0; i < units.length; i++) {
            const a = units[i];
            if (a.destroyed)
                continue;
            a.pos.x += a.vel.x * exports.DT;
            a.pos.y += a.vel.y * exports.DT;
            for (let j = 0; j < units.length; j++) {
                const b = units[j];
                if (j === i || b.destroyed)
                    continue;
                const dx = a.pos.x + a.com.x - (b.pos.x + b.com.x);
                const dy = a.pos.y + a.com.y - (b.pos.y + b.com.y);
                const d = len(dx, dy);
                const rr = a.radius + b.radius;
                if (!(d < rr) || !a.solid || !b.solid || d === 0)
                    continue;
                const ux = dx / d;
                const uy = dy / d;
                const wa = a.targetInRange ? ANCHOR_WEIGHT : 1;
                const wb = b.targetInRange ? ANCHOR_WEIGHT : 1;
                const ov = rr - d;
                const fa = (wb / (wa + wb)) * ov;
                const fb = (wa / (wa + wb)) * ov;
                a.pos.x += ux * fa;
                a.pos.y += uy * fa;
                b.pos.x -= ux * fb;
                b.pos.y -= uy * fb;
                a.pos.y = Math.max(-Y_BOUND, Math.min(Y_BOUND, a.pos.y));
                b.pos.y = Math.max(-Y_BOUND, Math.min(Y_BOUND, b.pos.y));
                if (!a.targetInRange && b.targetInRange) {
                    a.vel.x = 0;
                    a.vel.y = 0;
                }
            }
        }
    }
    // ------------------------------------------------------------------ attacks
    handleProjectileImpacts() {
        for (const p of this.projectiles) {
            if (p.destroyed || p.collidedWith < 0)
                continue;
            p.destroyed = true;
            const target = this.getUnit(p.collidedWith);
            // The shooter may be dead by impact time: lifesteal/reflect-back silently skip.
            const attacker = this.getUnit(p.ownerId) ?? null;
            if (target)
                this.applyDmg(target, attacker, p.srcStats, p.skillId ? { source: 'skill', skillId: p.skillId } : { source: 'ranged' });
        }
    }
    /**
     * HandleAreaProjectiles (0x7C88C3C, build 2026_11_16_09_55). Areas without the 2026_11 fields
     * take exactly the old path (move by Velocity * dt, Timer += dt, the `>` pulse that resets to 0,
     * the final pulse on Timer > Duration). Per area, in table order:
     *   FollowSource: owner gone (or, with RetargetOnImpact, killed / Hp <= 0) destroys the area with
     *     no hit; else Position and Velocity are copied from the owner and the move is skipped.
     *   else: TrackSpeed > 0 rewrites Velocity (TrackingVelocity); the step is dt, or with HitOnPass
     *     Clamp(Timer + dt, 0, dt) so a delayed sweep starts moving only once its Timer crosses 0.
     *   Timer += dt; HitOnPass and Timer > 0: PassDamage.
     *   HasPulse: PulseTimer += dt; PulsesRemaining >= 1: while PulseTimer >= PulseDuration subtract
     *     it, PulsesRemaining -= 1 and pulse, then HasPulse = PulsesRemaining > 0; otherwise the old
     *     PulseTimer > PulseDuration: PulseTimer = 0 and pulse.
     *   Timer > Duration: HasFinalPulse hits (RetargetedSkillDamage with RetargetOnImpact, else the
     *     area hit), then the area is destroyed.
     */
    handleAreaProjectiles() {
        for (const a of this.areaProjectiles) {
            if (a.destroyed)
                continue;
            if (a.followSource) {
                const src = this.getUnit(a.ownerId);
                if (!src || (a.retargetOnImpact && (src.killed || src.hp <= 0))) {
                    a.destroyed = true;
                    continue;
                }
                a.pos = { x: src.pos.x, y: src.pos.y };
                a.vel = { x: src.vel.x, y: src.vel.y };
            }
            else {
                if ((a.trackSpeed ?? 0) > 0)
                    a.vel = this.trackingVelocity(a);
                const step = a.hitOnPass ? Math.min(Math.max(a.timer + exports.DT, 0), exports.DT) : exports.DT;
                a.pos.x += a.vel.x * step;
                a.pos.y += a.vel.y * step;
            }
            a.timer += exports.DT;
            if (a.hitOnPass && a.timer > 0)
                this.passDamage(a);
            if (a.hasPulse) {
                a.pulseTimer += exports.DT;
                if ((a.pulsesRemaining ?? 0) >= 1) {
                    while ((a.pulsesRemaining ?? 0) >= 1 && a.pulseTimer >= a.pulseDuration) {
                        a.pulseTimer -= a.pulseDuration;
                        a.pulsesRemaining = (a.pulsesRemaining ?? 0) - 1;
                        this.aoeDamage(a);
                    }
                    a.hasPulse = (a.pulsesRemaining ?? 0) > 0;
                }
                else if (a.pulseTimer > a.pulseDuration) {
                    a.pulseTimer = 0;
                    this.aoeDamage(a);
                }
            }
            if (a.timer > a.duration) {
                if (a.hasFinalPulse) {
                    if (a.retargetOnImpact)
                        this.retargetedSkillDamage(a);
                    else
                        this.aoeDamage(a);
                }
                a.destroyed = true;
            }
        }
    }
    /**
     * AoeDamage(area, radius) (0x7C8BA34): the attacker is the owner unit if still in the table;
     * ColumnHit areas go to ColumnDamage, the rest to the circular AoeDamage (0x7C8C000).
     */
    aoeDamage(a) {
        const owner = this.getUnit(a.ownerId) ?? null;
        a.lastPulseTick = this.tickCount;
        const origin = { source: 'skill', skillId: a.skillId };
        if (a.columnHit) {
            // ColumnDamage (0x7C8BC24): |unit Position.x - area Position.x| < Radius + unit Radius,
            // Position only (no CenterOfMass), any height. Targetable, not Destroyed, other side.
            for (const u of [...this.units]) {
                if (u.destroyed || !u.targetable || u.isAlly === a.isAllied)
                    continue;
                if (Math.abs(u.pos.x - a.pos.x) < a.radius + u.radius)
                    this.applyDmg(u, owner, a.srcStats, origin);
            }
            return;
        }
        // Unit CENTER inside the radius; the unit's own radius is NOT added (0x7C8C000).
        for (const u of [...this.units]) {
            if (u.destroyed || !u.targetable || u.isAlly === a.isAllied)
                continue;
            const d = len(u.pos.x + u.com.x - a.pos.x, u.pos.y + u.com.y - a.pos.y);
            if (d < a.radius)
                this.applyDmg(u, owner, a.srcStats, origin);
        }
    }
    /** WeaponBarrage IsAliveEnemy (0x7C88184): other side, targetable, not destroyed, not killed, Hp > 0. */
    isAliveEnemy(u, isAlly) {
        return u.isAlly !== isAlly && u.targetable && !u.destroyed && !u.killed && u.hp > 0;
    }
    /**
     * TrackingVelocity (0x7C8ADAC): among alive enemies (and, when TrackRange > 0 and the owner is
     * found, only those with |x - owner.x| <= TrackRange), the one with the smallest |x - area.x|
     * (first wins a tie); Velocity = (Clamp(dx * 4, -TrackSpeed, TrackSpeed), 0). None: (0, 0).
     */
    trackingVelocity(a) {
        const range = a.trackRange ?? 0;
        const src = range > 0 ? this.getUnit(a.ownerId) : undefined;
        let bestDx = 0;
        let bestAbs = Infinity;
        for (const u of this.units) {
            if (!this.isAliveEnemy(u, a.isAllied))
                continue;
            if (src && Math.abs(u.pos.x - src.pos.x) > range)
                continue;
            const dx = u.pos.x - a.pos.x;
            if (Math.abs(dx) < bestAbs) {
                bestAbs = Math.abs(dx);
                bestDx = dx;
            }
        }
        const speed = a.trackSpeed ?? 0;
        return { x: Math.min(Math.max(bestDx * 4, -speed), speed), y: 0 };
    }
    /**
     * PassDamage (0x7C8B3E0): dir = Velocity.X < 0 ? -1 : 1; every alive-looking enemy (targetable,
     * not destroyed, not killed; Hp is not checked) with rel = (x - area.x) * dir inside
     * [-(Radius + |Velocity.X| * dt), Radius] and not yet in HitUnitIds is added to it and hit.
     */
    passDamage(a) {
        const owner = this.getUnit(a.ownerId) ?? null;
        if (!a.hitUnitIds)
            a.hitUnitIds = new Set();
        const dir = a.vel.x < 0 ? -1 : 1;
        const back = -(a.radius + Math.abs(a.vel.x) * exports.DT);
        for (const u of [...this.units]) {
            if (!u.targetable || u.destroyed || u.killed || u.isAlly === a.isAllied)
                continue;
            const rel = (u.pos.x - a.pos.x) * dir;
            if (rel > a.radius || rel < back || a.hitUnitIds.has(u.id))
                continue;
            a.hitUnitIds.add(u.id);
            a.lastPulseTick = this.tickCount;
            this.applyDmg(u, owner, a.srcStats, { source: 'skill', skillId: a.skillId });
        }
    }
    /**
     * RetargetedSkillDamage (0x7C8BB1C): only while the owner unit is in the table; the target is
     * WeaponBarrage.FindTarget (0x7C87D7C): the owner's current target if it is an alive enemy,
     * else the alive enemy with the smallest |Position - owner.Position| (first wins a tie). The
     * area jumps to the target's Position + CenterOfMass and the one target takes the hit.
     */
    retargetedSkillDamage(a) {
        const src = this.getUnit(a.ownerId);
        if (!src)
            return;
        let target;
        const current = src.targetId >= 0 ? this.getUnit(src.targetId) : undefined;
        if (current && this.isAliveEnemy(current, src.isAlly)) {
            target = current;
        }
        else {
            let best = Infinity;
            for (const u of this.units) {
                if (!this.isAliveEnemy(u, src.isAlly))
                    continue;
                const d = len(u.pos.x - src.pos.x, u.pos.y - src.pos.y);
                if (d < best) {
                    best = d;
                    target = u;
                }
            }
        }
        if (!target)
            return;
        a.targetId = target.id;
        a.pos = { x: target.pos.x + target.com.x, y: target.pos.y + target.com.y };
        a.lastPulseTick = this.tickCount;
        this.applyDmg(target, src, a.srcStats, { source: 'skill', skillId: a.skillId });
    }
    handleUnits() {
        for (const u of this.units) {
            if (u.destroyed)
                continue;
            // Timed entities (skill summons) burn down and vanish before acting.
            // DestroyTimer is FD6 and loses FD6(dt) = 0.099999 per tick (HandleUnits 0x77F3F50).
            if (u.destroyTimer !== undefined) {
                u.destroyTimer = (Math.round(u.destroyTimer * 1e6) - 99999) / 1e6;
                if (u.destroyTimer <= 0) {
                    u.destroyed = true;
                    continue;
                }
            }
            // Targeting: nearest opposite center, re-chosen every tick, no memory.
            let best = null;
            let bestDist = Infinity;
            const myCx = u.pos.x + u.com.x;
            const myCy = u.pos.y + u.com.y;
            for (const t of this.units) {
                if (t.destroyed || !t.targetable || t.id === u.id || t.isAlly === u.isAlly)
                    continue;
                const d = len(t.pos.x + t.com.x - myCx, t.pos.y + t.com.y - myCy);
                if (d < bestDist) {
                    bestDist = d;
                    best = t;
                }
            }
            if (best) {
                const tx = best.pos.x + best.com.x;
                const ty = best.pos.y + best.com.y;
                u.targetId = best.id;
                u.lookDir = { x: (tx - myCx) / bestDist, y: (ty - myCy) / bestDist };
                u.targetInRange = bestDist < u.radius + u.attackRange + best.radius; // strict <
                u.sign = myCx < tx ? 1 : -1;
            }
            else {
                u.targetId = -1;
                u.sign = u.isAlly ? 1 : -1;
                u.lookDir = { x: u.sign, y: 0 };
                u.targetInRange = false;
            }
            // Regen (HandleUnits 0x77F4534, build 2026_10_08_09_03): unconditional, for every unit
            // not Destroyed, killed ones included and with no regen check:
            // Hp = Min(Hp + HealthRegen * HpMaxNoMulti * (dt / SecondsToFullyRegenerate), HpMax).
            // A unit killed earlier in this tick therefore still regenerates on its own turn.
            u.hp = Math.min(u.hp + (u.stats.healthRegen * u.stats.hpMaxNoMulti * exports.DT) / this.regenDivisor, u.stats.hpMax);
            // The single-timer state machine (0x773FFCC).
            const inc = (0, constants_1.attackIncRaw)(u.stats.attackSpeedMulti);
            if (u.state === 'idle') {
                if (u.targetInRange)
                    u.state = 'windingUp'; // no increment this tick
            }
            else if (u.state === 'windingUp') {
                u.timerMicro += inc;
                if (u.timerMicro >= u.windupMicro && u.targetInRange) {
                    this.executeAttack(u);
                    u.state = 'onCooldown';
                    // Double-attack roll: ALWAYS consumed, even when it cannot proc.
                    const proc = this.rng.rollLE(u.stats.doubleDamageChance);
                    if (!u.doubleAttack && proc) {
                        u.timerMicro = Math.floor(u.windupMicro * 0.75); // DoubleAttackSpeedUp = 4
                        u.doubleAttack = true;
                        u.state = 'windingUp';
                    }
                }
                else if (!u.targetInRange) {
                    u.state = 'idle';
                    u.timerMicro = 0;
                    u.doubleAttack = false;
                }
            }
            else {
                u.timerMicro += inc;
                if (u.timerMicro >= u.durationMicro) {
                    u.state = 'idle';
                    u.timerMicro = 0;
                    u.doubleAttack = false;
                }
            }
        }
    }
    executeAttack(u) {
        const target = this.getUnit(u.targetId);
        if (!target)
            return;
        const snapshot = { ...u.stats };
        // Nth attack (ExecuteAttack 0x782FC90, build 2026_10_27_09_45): AttackCount += 1, then when
        // NthAttackInterval >= 1 and AttackCount % NthAttackInterval == 0 this attack's stats copy
        // carries Dmg x (1 + NthAttackDamageMulti). The copy feeds both the melee ApplyDmg and the
        // projectile, so ranged shots get it too.
        u.attackCount++;
        if (u.nthAttackInterval >= 1 && u.attackCount % u.nthAttackInterval === 0 && snapshot.nthAttackDamageMulti) {
            const f = 1 + snapshot.nthAttackDamageMulti;
            snapshot.dmg *= f;
            if (snapshot.buffParts) {
                const parts = {};
                for (const k in snapshot.buffParts)
                    parts[k] = snapshot.buffParts[k] * f;
                snapshot.buffParts = parts;
            }
        }
        const origin = u.skillId ? { source: 'skill', skillId: u.skillId } : { source: u.projectile ? 'ranged' : 'melee' };
        if (!u.projectile) {
            this.applyDmg(target, u, snapshot, origin);
            return;
        }
        // Ranged (ExecuteAttack 0x77F58C8, build 2026_10_08_09_03). The muzzle, with s = Sign and
        // H = HandOffset + UnitOffSet, W = WeaponOffset, both scaled component-wise by (s, 1):
        //   not aiming: start = Position + (H + W) * (s, 1)
        //   aiming:     d0 = Normalize(myCenter - targetCenter)          (sic: from the target)
        //               start1 = Position + H' + s * Rotate(W', d0)
        //               d1 = aim direction from start1 (ballistic or straight)
        //               start = Position + H' + s * Rotate(W', d1)
        // with Rotate(w, d) = (w.x*d.x - w.y*d.y, w.x*d.y + w.y*d.x). The shot then leaves `start`
        // aimed at the target's center. If start is closer to the target's center than to the
        // shooter's own center (squared lengths, strict <), the hit is applied at once instead.
        const cfg = u.projectile;
        const s = u.sign;
        const mcx = u.pos.x + u.com.x;
        const mcy = u.pos.y + u.com.y;
        const tx = target.pos.x + target.com.x;
        const ty = target.pos.y + target.com.y;
        const hx = ((cfg.handOffset?.x ?? 0) + u.unitOffset.x) * s;
        const hy = (cfg.handOffset?.y ?? 0) + u.unitOffset.y;
        const wx = (cfg.weaponOffset?.x ?? 0) * s;
        const wy = cfg.weaponOffset?.y ?? 0;
        const aimFrom = (ox, oy) => {
            if (cfg.affectedByGravity)
                return ballisticDirection(tx - ox, ty - oy, cfg.speed);
            const dl = len(tx - ox, ty - oy);
            return dl > 0 ? { x: (tx - ox) / dl, y: (ty - oy) / dl } : { x: 0, y: 0 };
        };
        let px;
        let py;
        if (cfg.isAiming) {
            const d0l = len(mcx - tx, mcy - ty);
            const d0 = d0l > 0 ? { x: (mcx - tx) / d0l, y: (mcy - ty) / d0l } : { x: 0, y: 0 };
            const p1x = u.pos.x + hx + s * (wx * d0.x - wy * d0.y);
            const p1y = u.pos.y + hy + s * (wx * d0.y + wy * d0.x);
            const d1 = aimFrom(p1x, p1y);
            px = u.pos.x + hx + s * (wx * d1.x - wy * d1.y);
            py = u.pos.y + hy + s * (wx * d1.y + wy * d1.x);
        }
        else {
            px = u.pos.x + hx + wx;
            py = u.pos.y + hy + wy;
        }
        const toTarget2 = (px - tx) * (px - tx) + (py - ty) * (py - ty);
        const toSelf2 = (px - mcx) * (px - mcx) + (py - mcy) * (py - mcy);
        if (toTarget2 < toSelf2) {
            this.applyDmg(target, u, snapshot, origin);
            return;
        }
        const dir = aimFrom(px, py);
        const dirX = dir.x;
        const dirY = dir.y;
        this.projectiles.push({
            id: this.nextId++,
            pos: { x: px, y: py },
            vel: { x: dirX * u.projectile.speed, y: dirY * u.projectile.speed },
            radius: u.projectile.collisionRadius,
            speed: u.projectile.speed,
            isAllied: u.isAlly,
            gravity: u.projectile.affectedByGravity,
            ownerId: u.id,
            collidedWith: -1,
            srcStats: snapshot,
            destroyed: false,
            skillId: u.skillId,
        });
    }
    /**
     * GetDamage + ApplyDmg (0x782F53C / 0x782EED0, build 2026_10_27_09_45). Rolls, in order:
     * dodge (a dodge stops here), block, reflect, crit. The reflect roll is ALWAYS consumed but
     * only counts on a hit that was not blocked (`tbz w22` skips the compare and stores false).
     */
    applyDmg(target, attacker, stats, origin = {}) {
        const at = (u) => ({ x: u.pos.x + u.com.x, y: u.pos.y + u.com.y });
        const dodged = this.rng.rollLE(target.stats.dodgeChance);
        if (dodged) {
            this.emit({ targetId: target.id, attackerId: attacker?.id ?? -1, dmg: 0, dodged: true, ...origin, ...at(target) });
            return;
        }
        const blocked = this.rng.rollLE(target.stats.blockChance);
        const reflectRoll = this.rng.rollLE(target.stats.reflectChance);
        const reflected = !blocked && reflectRoll;
        const critical = this.rng.rollLT(stats.criticalChance);
        // A crit on a target with CriticalDamageReduction (GetDamage 0x782F53C, 2026_10_27_09_45):
        // (Dmg x CriticalMulti) x (1 - Min(Max(reduction, 0), 1)). No extra roll.
        const critKeep = critical ? 1 - Math.min(Math.max(target.stats.criticalDamageReduction || 0, 0), 1) : 1;
        let dmg = critical ? stats.dmg * stats.criticalMulti * critKeep : stats.dmg;
        // Simulator-only test dummy: a fixed share of the target's HpMax, floored (see UnitSpec).
        const td = attacker?.testDummy;
        if (td)
            dmg = Math.max(0, Math.min(td.hitFraction * target.stats.hpMax, target.hp - td.floorFraction * target.stats.hpMax));
        let buffDmg;
        if (stats.buffParts) {
            buffDmg = {};
            for (const k in stats.buffParts)
                buffDmg[k] = critical ? stats.buffParts[k] * stats.criticalMulti * critKeep : stats.buffParts[k];
        }
        this.emit({ targetId: target.id, attackerId: attacker?.id ?? -1, dmg, blocked, critical, reflected, buffDmg, ...origin, ...at(target) });
        if (!blocked) {
            target.hp -= dmg;
            if (target.hp <= 0)
                this.kill(target);
            if (attacker && stats.lifeSteal > 0) {
                const heal = dmg * stats.lifeSteal;
                attacker.hp = Math.min(attacker.hp + heal, attacker.stats.hpMax);
                this.emit({ targetId: attacker.id, attackerId: attacker.id, dmg: heal, heal: true, source: 'lifesteal', ...at(attacker) });
            }
        }
        // Reflect: the full rolled damage back (never on a blocked hit, see above). Direct
        // subtraction: no re-roll, no chain, no lifesteal, but it can kill the attacker.
        if (reflected && attacker) {
            attacker.hp -= dmg;
            if (attacker.hp <= 0)
                this.kill(attacker);
            this.emit({ targetId: attacker.id, attackerId: target.id, dmg, source: 'reflect', ...at(attacker) });
        }
    }
    /**
     * ApplyDmg (0x77F4BD0) on Hp <= 0: IsKilled = true and the unit joins EntitiesToDestroy.
     * IsTargetable is NOT cleared and nothing in the tick reads IsKilled, so for the rest of the
     * tick the dead unit still acts, can still be targeted, hit by areas and reflect damage.
     */
    kill(u) {
        if (u.killed)
            return;
        u.killed = true;
    }
    /** Display-only: tags the event with what produced the hit; never read by the combat. */
    emit(e) {
        const ev = {
            tick: this.tickCount,
            dodged: false,
            blocked: false,
            critical: false,
            reflected: false,
            heal: false,
            ...e,
        };
        this.tickEvents.push(ev);
        if (this.keepEvents)
            this.events.push(ev);
    }
    sweepDestroyed() {
        // Killed units survive until this sweep at the START of the next frame, as in the game.
        for (const u of this.units)
            if (u.killed)
                u.destroyed = true;
        for (let i = this.units.length - 1; i >= 0; i--)
            if (this.units[i].destroyed)
                this.units.splice(i, 1);
        for (let i = this.projectiles.length - 1; i >= 0; i--)
            if (this.projectiles[i].destroyed)
                this.projectiles.splice(i, 1);
        for (let i = this.areaProjectiles.length - 1; i >= 0; i--)
            if (this.areaProjectiles[i].destroyed)
                this.areaProjectiles.splice(i, 1);
    }
}
exports.CombatScene = CombatScene;
/**
 * Ballistic launch direction for gravity projectiles: ExecuteAttack calls the same
 * GetBallisticStartDirection (0x77EE220 -> GetBallisticAngle 0x77F665C) as the Arrows and
 * Shuriken skills, the low-arc solution with no special case, so dx = 0 aims straight up or
 * down. A negative discriminant makes the game's Fixed64.Sqrt throw, and no handler on the
 * combat path catches it (see SkillManager.fireBallistic); weapon ranges in the config
 * (AttackRange <= 7 vs v^2/g >= 22.9) never get there, the straight aim only keeps a debug
 * spawn override running.
 */
function ballisticDirection(dx, dy, speed) {
    const g = -exports.GRAVITY_Y; // 9.81, positive
    const v2 = speed * speed;
    const disc = v2 * v2 - g * (g * dx * dx + 2 * dy * v2);
    if (disc < 0) {
        const d = len(dx, dy) || 1;
        return { x: dx / d, y: dy / d };
    }
    // atan2 with g*dx as the second argument carries dx's sign into the quadrant, so
    // cos(theta) already points toward the target; the binary's explicit negate is its own
    // sign convention for the same result.
    const theta = Math.atan2(v2 - Math.sqrt(disc), g * dx);
    return { x: Math.cos(theta), y: Math.sin(theta) };
}

},"utils/constants.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SIM_DT_RAW = exports.SKILL_MECHANICS = exports.MAX_ACTIVE_PETS = exports.RARITIES = exports.AGES = void 0;
exports.petSlotCount = petSlotCount;
exports.skillSlotCount = skillSlotCount;
exports.attackIncRaw = attackIncRaw;
exports.fd6MicroFromF64 = fd6MicroFromF64;
exports.attackCycleTicks = attackCycleTicks;
exports.attackIntervalSeconds = attackIntervalSeconds;
exports.doubleCycleTicks = doubleCycleTicks;
exports.doubleCycleSeconds = doubleCycleSeconds;
exports.doubleSecondStrikeSeconds = doubleSecondStrikeSeconds;
exports.attackTimingTicks = attackTimingTicks;
exports.weaponHitsPerSecond = weaponHitsPerSecond;
// Ages and rarities come from the newest build's GameTiers.json (see gameTiers.ts).
var gameTiers_1 = require("utils/gameTiers.js");
Object.defineProperty(exports, "AGES", { enumerable: true, get: function () { return gameTiers_1.AGES; } });
Object.defineProperty(exports, "RARITIES", { enumerable: true, get: function () { return gameTiers_1.RARITIES; } });
/**
 * Active pet slots, still used only by the screenshot reader (src/utils/ocr/autoSync.ts and
 * AutoSyncModal), which does not receive the configs yet. Equals PetBaseConfig.PetSlotsCount in
 * 2026_10_08_09_03 and the PetSlot<n> segment count in 2026_11_16_09_55; everything else reads
 * petSlotCount below.
 */
exports.MAX_ACTIVE_PETS = 3;
/**
 * Pet / skill slot count of a fully progressed player, for the selected config.
 *
 * Up to 2026_10_27 the configs carry it: PetBaseConfig.PetSlotsCount and
 * SkillBaseConfig.SkillSlotsCount. From 2026_11_16 both are gone (SkillBaseConfig.json is no
 * longer exported). In the 2026_11_16_09_55 binary each slot is a player segment:
 * Features..cctor (0x7C4BB24) builds Features.PetSlots = [PetSlot0, PetSlot1, PetSlot2] and
 * Features.SkillSlots = [SkillSlot0, SkillSlot1, SkillSlot2], and
 * SharedGameConfigExtensions.GetUnlockedPetSlotCount (0x7C3E344) / GetUnlockedSkillSlotCount
 * (0x7C3DF04) count the slots whose segment (GameConfig.PlayerSegments.TryGetValue) matches the
 * player; GetLockedPetSlotsCount (0x7C3E6A4) / GetLockedSkillSlotCount (0x7C3E264) are
 * PetSlots.Count / SkillSlots.Count minus that. Every slot segment ("PetSlot<n>", "SkillSlot<n>")
 * is defined in PlayerSegments.json, so a fully progressed player has one slot per such segment.
 * Null while neither source is loaded.
 */
function slotSegmentCount(playerSegments, prefix) {
    if (!playerSegments)
        return null;
    const re = new RegExp(`^${prefix}\\d+$`);
    const n = Object.keys(playerSegments).filter((k) => re.test(k)).length;
    return n > 0 ? n : null;
}
function petSlotCount(petBaseConfig, playerSegments) {
    if (typeof petBaseConfig?.PetSlotsCount === 'number')
        return petBaseConfig.PetSlotsCount;
    return slotSegmentCount(playerSegments, 'PetSlot');
}
function skillSlotCount(skillBaseConfig, playerSegments) {
    if (typeof skillBaseConfig?.SkillSlotsCount === 'number')
        return skillBaseConfig.SkillSlotsCount;
    return slotSegmentCount(playerSegments, 'SkillSlot');
}
/**
 * Skill Mechanics Definitions
 * Defines hit counts, AOE status, and timing/intervals for skills.
 *
 * Key Rules (reverse-engineered from libil2cpp.so 2.8.2 — SkillBuilder.GetSkillDamageCount,
 * HandleAreaProjectiles / AoeDamage; confirmed level/rarity/ascension-INVARIANT):
 * - Library `Damage` is the TOTAL per activation; only Damage/Health scale per level.
 * - `count` is a DIVISOR by default (Damage split into `count` projectiles/pulses -> total = Damage);
 *   it becomes a MULTIPLIER only when `damageIsPerHit` (each hit deals the full Damage).
 * - isSingleTarget: target nearest, re-target on kill. isAOE: hit every unit in radius.
 * - `count` is the nominal split, NOT what lands: DPS and landed hit counts come from the engine
 *   (src/engine/skillYield.ts), e.g. Rain of Arrows lands 10 of 15 pulses, the Drone 10-12 shots.
 */
exports.SKILL_MECHANICS = {
    // --- Buff Skills (No direct damage, apply bonuses while active) ---
    "0": { count: 0 }, // Meat: Healing Buff
    "Meat": { count: 0 },
    "1": { count: 0 }, // Morale: Damage + Healing Buff
    "Morale": { count: 0 },
    "6": { count: 0 }, // Berserk: Damage Buff
    "Berserk": { count: 0 },
    "12": { count: 0 }, // Buff: Generic Buff
    "Buff": { count: 0 },
    "13": { count: 0 }, // HigherMorale: Damage + Healing Buff
    "HigherMorale": { count: 0 },
    // --- Multi-Hit Single Target Skills (Target nearest, re-target on kill) ---
    "2": { count: 3, isSingleTarget: true, delay: 0.2, descriptionIsPerHit: true }, // Arrows (Per Arrow)
    "Arrows": { count: 3, isSingleTarget: true, delay: 0.2, descriptionIsPerHit: true },
    "3": { count: 5, isSingleTarget: true, delay: 0.2, descriptionIsPerHit: true }, // Shuriken (Per Shuriken)
    "Shuriken": { count: 5, isSingleTarget: true, delay: 0.2, descriptionIsPerHit: true },
    "11": { count: 5, isAOE: true, interval: 0.2, delay: 0.1, descriptionIsPerHit: true }, // Lightning: Damage split into 5 (RE)
    "Lightning": { count: 5, isAOE: true, interval: 0.2, delay: 0.1, descriptionIsPerHit: true },
    // --- Multi-Hit AOE Skills ---
    "4": { count: 8, isAOE: true, interval: 0.15, descriptionIsPerHit: true }, // Shout (Per Hit)
    "Shout": { count: 8, isAOE: true, interval: 0.15, descriptionIsPerHit: true },
    "5": { count: 5, isAOE: true, interval: 0.3, delay: 1.0, descriptionIsPerHit: true }, // Meteorite (Per Hit)
    "Meteorite": { count: 5, isAOE: true, interval: 0.3, delay: 1.0, descriptionIsPerHit: true },
    "16": { count: 3, isAOE: true, interval: 0.3, delay: 0.5, descriptionIsPerHit: true }, // CannonBarrage (Per Hit)
    "CannonBarrage": { count: 3, isAOE: true, interval: 0.3, delay: 0.5, descriptionIsPerHit: true },
    // --- Single Hit AOE Skills ---
    "7": { count: 2, isAOE: true, delay: 0.25 }, // Stampede (Avg 2 hits/target, Per Hit)
    "Stampede": { count: 2, isAOE: true, delay: 0.25, damageIsPerHit: true },
    "8": { count: 3, isAOE: true, delay: 0.5, damageIsPerHit: true }, // Thorns: 3 full-damage pulses (RE)
    "Thorns": { count: 3, isAOE: true, delay: 0.5, damageIsPerHit: true },
    "9": { count: 1, isAOE: true, delay: 1.5 }, // Bomb (Total)
    "Bomb": { count: 1, isAOE: true, delay: 1.5 },
    "10": { count: 1, isAOE: true, delay: 0.5 }, // Worm (Total)
    "Worm": { count: 1, isAOE: true, delay: 0.5 },
    "14": { count: 15, isAOE: true, interval: 0.2, delay: 0.5 }, // RainOfArrows (Total / hits)
    "RainOfArrows": { count: 15, isAOE: true, interval: 0.2, delay: 0.5 },
    "15": { count: 3, isAOE: true, delay: 0.5, interval: 0.25, damageIsPerHit: true, descriptionIsPerHit: true }, // StrafeRun (Per Hit)
    "StrafeRun": { count: 3, isAOE: true, delay: 0.5, interval: 0.25, damageIsPerHit: true, descriptionIsPerHit: true },
    // --- Summon Skills (Creates entity that attacks periodically) ---
    "17": { count: 10, isAOE: false, isSingleTarget: true, interval: 0.8, isDuration: true, damageIsPerHit: true, descriptionIsPerHit: true }, // Drone
    "Drone": { count: 10, isAOE: false, isSingleTarget: true, interval: 0.8, isDuration: true, damageIsPerHit: true, descriptionIsPerHit: true },
    // --- Skills new in build 2026_11_16_09_55 (SkillBuilder, engine/skills.ts; count = the split
    // of Damage: GetSkillDamageCount 0x7C8088C, or the builder's own divisor) ---
    "InfiniteRenewal": { count: 0 }, // Damage + Healing Buff (SkillBuilder.IsBuff)
    "DeathStar": { count: 8, isAOE: true }, // 8 column pulses of Damage / 8
    "Stomp": { count: 1, isAOE: true }, // 4 hits: 40%, then 20% three times
    "GhostRush": { count: 3, isAOE: true },
    "RisingBlades": { count: 3, isAOE: true },
    "GiantForge": { count: 1, isAOE: true },
    "FiringSquad": { count: 12, isSingleTarget: true },
    "BarrelRoll": { count: 3, isAOE: true },
    "EternalLeaves": { count: 8, isAOE: true },
};
// === Attack timing (reverse-engineered from libil2cpp.so; RVAs for build 2026_10_08_09_03 in
// docs/attack-timing.md) ===
// Combat runs at 10 sim-ticks/s. One continuous AttackTimer per unit: it counts 0 -> windup
// (fires the hit) -> AttackDuration (resets), with NO reset at the windup fire. Per tick the
// timer advances by dt*attackSpeedMultiplier, where dt = floor(2^32/10)/2^32 ~= 0.09999999976s.
// All quantities are FD6 raw (value*1e6); the multiply truncates toward zero.
exports.SIM_DT_RAW = 429496729; // floor(2^32 / 10)
// Per-tick timer increment in FD6 raw units for a given attack-speed multiplier (>=1).
function attackIncRaw(mult) {
    return Math.floor((exports.SIM_DT_RAW * Math.round(mult * 1e6)) / 4294967296) || 1;
}
/**
 * FD6.op_Implicit(F64) (FromF64 0x71961B4): raw_fd6 = (raw_q32 * 10^6) >> 32, a floor. Weapon
 * windup and attack duration are F64 config values that SetUnitWeapon converts this way, so
 * 0.6666667000390589 (the Q32.32 of 2/3) is 666666 micro, not the rounded 666667.
 */
function fd6MicroFromF64(seconds) {
    const raw = BigInt(Math.round(seconds * 4294967296));
    return Number((raw * 1000000n) >> 32n);
}
/** Ticks to climb `micro` FD6 units at `inc` per tick; a phase always costs at least one tick. */
const climbTicks = (micro, inc) => Math.max(1, Math.ceil(micro / inc));
// Single-attack cycle in ticks: ceil(AttackDuration / inc) ticks + 1 idle re-acquire tick.
// WINDUP-INDEPENDENT (windup & recovery share one timer). Reproduces the measured table exactly.
function attackCycleTicks(mult, attackDuration = 1.5) {
    return climbTicks(fd6MicroFromF64(attackDuration), attackIncRaw(mult)) + 1;
}
// Single-attack interval (seconds). Each tick = 0.1s.
function attackIntervalSeconds(mult, attackDuration = 1.5) {
    return attackCycleTicks(mult, attackDuration) * 0.1;
}
// Double-attack cycle in ticks (both strikes, idle tick included). On a proc the game does NOT
// keep the timer: it re-seeds it to floor(0.75 * windup) from scratch (HandleUnits 0x77F3D34,
// re-seed 0x77F482C..0x77F4874), so the overshoot past the windup at the first fire is lost:
//   ceil(W / inc)                      first strike
// + ceil((D - floor(0.75 * W)) / inc)  re-seeded climb: second strike at W, then on to D
// + 1                                  idle re-acquire tick
function doubleCycleTicks(mult, windup, attackDuration = 1.5) {
    const inc = attackIncRaw(mult);
    const W = fd6MicroFromF64(windup);
    const D = fd6MicroFromF64(attackDuration);
    return climbTicks(W, inc) + climbTicks(D - Math.floor(W * 0.75), inc) + 1;
}
// Double-attack cycle (seconds), both strikes included.
function doubleCycleSeconds(mult, windup, attackDuration = 1.5) {
    return doubleCycleTicks(mult, windup, attackDuration) * 0.1;
}
// Gap between the two strikes of a double (seconds): the climb from floor(0.75*W) back to W.
function doubleSecondStrikeSeconds(mult, windup) {
    const W = fd6MicroFromF64(windup);
    return climbTicks(W - Math.floor(W * 0.75), attackIncRaw(mult)) * 0.1;
}
/**
 * Everything the windup changes in a battle, at one attack speed (the single-timer state machine,
 * src/engine/scene.ts, from 0x773FFCC): ticks to the hit from a standstill, then ticks from the hit
 * to the end of the attack (the timer keeps its overshoot), and with a double chance above zero the
 * re-climb from floor(0.75 * windup) to the second hit and on to the end. Attack speed never
 * changes in battle, so two windups with the same ticks fight identically.
 */
function attackTimingTicks(mult, windup, attackDuration, doubleChance) {
    const inc = attackIncRaw(mult);
    const W = fd6MicroFromF64(windup), D = fd6MicroFromF64(attackDuration);
    const toHit = climbTicks(W, inc);
    const rest = (t) => Math.max(1, Math.ceil((D - t) / inc));
    const single = [toHit, rest(toHit * inc)];
    if (!(doubleChance > 0))
        return single;
    const seed = Math.floor(W * 0.75);
    const again = climbTicks(W - seed, inc);
    return [...single, again, rest(seed + again * inc)];
}
// Steady-state weapon hits per second for a double chance d (each roll is independent and a
// double cannot chain): (1 + d) hits per ((1 - d) * single + d * double) seconds.
function weaponHitsPerSecond(mult, windup, attackDuration, doubleChance) {
    const d = Math.min(Math.max(doubleChance, 0), 1);
    const single = attackIntervalSeconds(mult, attackDuration);
    const dbl = doubleCycleSeconds(mult, windup, attackDuration);
    return (1 + d) / ((1 - d) * single + d * dbl);
}

},"utils/gameTiers.js":function(module,exports,require){
"use strict";
/**
 * Item ages and rarities, in game order, from the newest build's GameTiers.json
 * (reverseForge/game_tiers.py: WorldVisualConfig.AgeConfigs, the Rarity enum, DefaultColors via
 * RarityExtensions.GetColor, English names from the game's localization tables).
 *
 * No list here is written by hand: `loadGameTiers` fills the arrays in place before the app
 * renders (main.tsx), so module code can import them like constants. They are empty until then.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.rarityColor = exports.ageColor = exports.ageKey = exports.tierSlug = exports.RARITY_RGB = exports.AGE_RGB = exports.SKILLS_ORDER = exports.RARITIES = exports.AGES = exports.RARITY_TIERS = exports.AGE_TIERS = void 0;
exports.setSkillsOrder = setSkillsOrder;
exports.ageIndexOf = ageIndexOf;
exports.rarityIndexOf = rarityIndexOf;
exports.hexRgb = hexRgb;
exports.setGameTiers = setGameTiers;
exports.loadGameTiers = loadGameTiers;
exports.AGE_TIERS = [];
exports.RARITY_TIERS = [];
/** English age names by ItemId.Age ("Primitive" .. "Divine" in 2026_10). */
exports.AGES = [];
/** Rarity names by Rarity enum value ("Common" .. "Mythic" in 2026_10). */
exports.RARITIES = [];
/**
 * Every skill in the order the game's Skills screen lays them out: rarity rank, then CombatSkill
 * enum value (SkillLibrary.json Rarity, ManualSpriteMapping.json skills enum_value). The screenshot
 * reader maps grid cells onto it by position. Filled by `loadGameTiers` with the same version.
 */
exports.SKILLS_ORDER = [];
/** Fill SKILLS_ORDER from a SkillLibrary and the skills section of ManualSpriteMapping. */
function setSkillsOrder(skillLibrary, spriteMapping) {
    const enumOf = {};
    for (const v of Object.values(spriteMapping?.skills?.mapping ?? {})) {
        if (v && typeof v.name === 'string' && typeof v.enum_value === 'number')
            enumOf[v.name] = v.enum_value;
    }
    const ids = Object.keys(skillLibrary).filter(id => id in enumOf);
    ids.sort((a, b) => rarityIndexOf(skillLibrary[a].Rarity) - rarityIndexOf(skillLibrary[b].Rarity) || enumOf[a] - enumOf[b]);
    exports.SKILLS_ORDER.splice(0, exports.SKILLS_ORDER.length, ...ids);
}
/** [r, g, b] per age and per rarity, same order (the screenshot reader matches tile colours). */
exports.AGE_RGB = [];
exports.RARITY_RGB = [];
/** CSS name of a tier: its game key in lower case ("earlymodern", "mythic"). */
const tierSlug = (name) => name.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
exports.tierSlug = tierSlug;
/** Index of an age given its English name or game key, in any case, hyphens ignored. -1 if unknown. */
function ageIndexOf(name) {
    if (!name)
        return -1;
    const s = (0, exports.tierSlug)(name);
    return exports.AGE_TIERS.findIndex(t => (0, exports.tierSlug)(t.key) === s || (0, exports.tierSlug)(t.label) === s);
}
/** Game key of an age ("EarlyModern"): the sprite and asset prefix. */
const ageKey = (age) => exports.AGE_TIERS[age]?.key;
exports.ageKey = ageKey;
/** Index of a rarity by name, any case. -1 if unknown. */
function rarityIndexOf(name) {
    if (!name)
        return -1;
    const s = (0, exports.tierSlug)(name);
    return exports.RARITY_TIERS.findIndex(t => (0, exports.tierSlug)(t.key) === s);
}
/** '#RRGGBB' of an age or rarity, or undefined when the build has no such tier. */
const ageColor = (age) => exports.AGE_TIERS[age]?.color;
exports.ageColor = ageColor;
const rarityColor = (name) => exports.RARITY_TIERS[rarityIndexOf(name)]?.color;
exports.rarityColor = rarityColor;
/** [r, g, b] of '#RRGGBB'. */
function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const ALPHAS = [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90];
/**
 * CSS for every tier: variables (`--age-<slug>` hex, `--age-<slug>-rgb`, `--rarity-<slug>`
 * "r, g, b", `--rarity-<slug>-hex`) and the utility classes the app uses with them
 * (text-, bg-, border-, ring-, from-, shadow-, each also with a /N opacity).
 */
function tierCss() {
    const vars = [];
    const rules = [];
    const add = (group, t) => {
        const slug = (0, exports.tierSlug)(t.key);
        const [r, g, b] = hexRgb(t.color);
        const rgb = `${r}, ${g}, ${b}`;
        if (group === 'age') {
            vars.push(`--age-${slug}: ${t.color};`, `--age-${slug}-rgb: ${rgb};`);
        }
        else {
            vars.push(`--rarity-${slug}: ${rgb};`, `--rarity-${slug}-hex: ${t.color};`);
        }
        const c = `${group}-${slug}`;
        const rgba = (a) => `rgba(${rgb}, ${a})`;
        rules.push(`.text-${c}{color:${t.color}}`, `.border-${c}{border-color:${t.color}}`, `.ring-${c}{--tw-ring-color:${t.color}}`, `.from-${c}{--tw-gradient-from:${t.color} var(--tw-gradient-from-position);--tw-gradient-to:${rgba(0)} var(--tw-gradient-to-position);--tw-gradient-stops:var(--tw-gradient-from), var(--tw-gradient-to)}`, `.shadow-${c}{--tw-shadow-color:${t.color};--tw-shadow:var(--tw-shadow-colored)}`, group === 'rarity'
            ? `.bg-${c}{background-color:${t.color};background-image:linear-gradient(135deg, ${rgba(0.4)} 0%, ${rgba(0.15)} 100%)}`
            : `.bg-${c}{background-color:${t.color}}`);
        for (const a of ALPHAS) {
            const v = rgba(a / 100);
            rules.push(`.text-${c}\\/${a}{color:${v}}`, `.bg-${c}\\/${a}{background-color:${v}}`, `.border-${c}\\/${a}{border-color:${v}}`, `.ring-${c}\\/${a}{--tw-ring-color:${v}}`, `.shadow-${c}\\/${a}{--tw-shadow-color:${v};--tw-shadow:var(--tw-shadow-colored)}`);
        }
    };
    exports.AGE_TIERS.forEach(t => add('age', t));
    exports.RARITY_TIERS.forEach(t => add('rarity', t));
    return `:root{${vars.join('')}}\n${rules.join('\n')}`;
}
function apply(data) {
    const ages = [...data.ages].sort((a, b) => a.index - b.index);
    const rarities = [...data.rarities].sort((a, b) => a.index - b.index);
    exports.AGE_TIERS.splice(0, exports.AGE_TIERS.length, ...ages);
    exports.RARITY_TIERS.splice(0, exports.RARITY_TIERS.length, ...rarities);
    exports.AGES.splice(0, exports.AGES.length, ...ages.map(t => t.label));
    exports.RARITIES.splice(0, exports.RARITIES.length, ...rarities.map(t => t.key));
    exports.AGE_RGB.splice(0, exports.AGE_RGB.length, ...ages.map(t => hexRgb(t.color)));
    exports.RARITY_RGB.splice(0, exports.RARITY_RGB.length, ...rarities.map(t => hexRgb(t.color)));
    if (typeof document !== 'undefined') {
        let el = document.getElementById('game-tiers');
        if (!el) {
            el = document.createElement('style');
            el.id = 'game-tiers';
            document.head.appendChild(el);
        }
        el.textContent = tierCss();
    }
}
/** Fill the tier lists from data already in hand (tests, scripts). */
function setGameTiers(data) {
    apply(data);
}
/**
 * Load GameTiers.json from the newest config version that has one (versions.json order, newest
 * first, as GameDataContext picks it).
 */
async function loadGameTiers(baseUrl) {
    const res = await fetch(`${baseUrl}parsed_configs/versions.json`);
    const versions = res.ok ? await res.json() : [];
    versions.sort((a, b) => b.localeCompare(a));
    for (const v of versions) {
        const r = await fetch(`${baseUrl}parsed_configs/${v}/GameTiers.json`);
        if (!r.ok || (r.headers.get('content-type') || '').includes('html'))
            continue;
        apply(await r.json());
        const [lib, map] = await Promise.all([
            fetch(`${baseUrl}parsed_configs/${v}/SkillLibrary.json`).then(x => x.json()),
            fetch(`${baseUrl}parsed_configs/ManualSpriteMapping.json`).then(x => x.json()),
        ]);
        setSkillsOrder(lib, map);
        return v;
    }
    throw new Error('No config version has a GameTiers.json');
}

},"engine/types.js":function(module,exports,require){
"use strict";
/**
 * Core combat types, mirroring the game's CombatStats / UnitEntity / Projectile
 * (dump.cs:774691 / :774835, build 2026_09_02_09_08). See docs/combat-model.md.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.defaultStats = defaultStats;
function defaultStats() {
    // CombatStats.Create (0x773EE44): everything 0 except the two neutral multipliers.
    return {
        hpMax: 0,
        hpMaxNoMulti: 0,
        dmg: 0,
        moveSpeed: 2.0, // UnitConstants.DefaultMovespeed
        criticalChance: 0,
        criticalMulti: 1.0,
        blockChance: 0,
        dodgeChance: 0,
        healthRegen: 0,
        lifeSteal: 0,
        doubleDamageChance: 0,
        attackSpeedMulti: 1.0,
        reflectChance: 0,
        criticalDamageReduction: 0,
        nthAttackDamageMulti: 0,
    };
}

},"engine/modes.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WaveRunner = exports.MISSION_ENEMY_BASE_X = exports.MISSION_PLAYER_RADIUS = void 0;
exports.mainBattleFormation = mainBattleFormation;
exports.missionFormation = missionFormation;
exports.missionSoloPlayerPosition = missionSoloPlayerPosition;
exports.timerFrames = timerFrames;
exports.pvpHpMultiplier = pvpHpMultiplier;
exports.setupPvp = setupPvp;
exports.runPvp = runPvp;
// ---------------------------------------------------------------------------------------------
// Formations (FormationBuilder 0x7703084, GuildWar 0x778784c, Mission 0x7706e04)
// ---------------------------------------------------------------------------------------------
/** Main battle: columns of 3 (2 when the wave has 4 or fewer), spacing 1.0, growing away. */
function mainBattleFormation(count, spacing = 1.0) {
    const perCol = count > 4 ? 3 : 2;
    const out = [];
    for (let i = 0; i < count; i++) {
        const col = Math.floor(i / perCol);
        const j = i % perCol;
        out.push({ x: col * spacing, y: (j - perCol / 2 + 0.5) * spacing });
    }
    return out;
}
/**
 * MissionFormationBuilder.GetPositions (0x77AF1B0). maxPerCol = count > 10 ? 3 : 2, and the
 * columns ALTERNATE between maxPerCol and maxPerCol - 1 units (n = min(maxPerCol - col % 2,
 * remaining)). Unit j of column col sits at
 *   x = col - 0.4 * j
 *   y = (j - n / 2 + c) * 1.4 + (count >= 11 ? 0.5 : 0),  c = 0.5 when n % 2 == col % 2, else 0
 * (n / 2 is fractional). Six units therefore make four columns 2-1-2-1, not three columns of 2.
 */
function missionFormation(count) {
    const maxPerCol = count > 10 ? 3 : 2;
    const yShift = count >= 11 ? 0.5 : 0;
    const out = [];
    let remaining = count;
    for (let col = 0; remaining > 0; col++) {
        const n = Math.min(maxPerCol - (col % 2), remaining);
        const c = n % 2 === col % 2 ? 0.5 : 0;
        for (let j = 0; j < n; j++)
            out.push({ x: col - 0.4 * j, y: (j - n / 2 + c) * 1.4 + yShift });
        remaining -= n;
    }
    return out;
}
/**
 * Where a mission participant stands (MissionCombatScene.SetupPlayers 0x780E5A0 ->
 * SetupPlayerGroup 0x780EB60 -> GuildWarFormationBuilder.GetPositions 0x783FB1C, ally side).
 * Melee members form the first group at xOffset 2; ranged members the second group at
 * xOffset = (columns used by the melee group) + 2 + 1. A lone player is the only unit of its
 * group, so it stands at (-2, 0) with a melee weapon and at (-3, 0) with a ranged one.
 */
function missionSoloPlayerPosition(isRanged) {
    return { x: isRanged ? -3 : -2, y: 0 };
}
/** Mission participants' collider radius: SetupPlayerGroup writes F64.Ratio100(50) = 0.5. */
exports.MISSION_PLAYER_RADIUS = 0.5;
/** Mission enemies spawn at the absolute base (15, 0) (MissionCombatScene.SetupEnemies). */
exports.MISSION_ENEMY_BASE_X = 15;
/** dt in Q32.32: F64.Ratio(1, 10). */
const DT_RAW_Q32 = 429_496_729;
/**
 * Frames a battle timer of `seconds` lets run: the game subtracts dt BEFORE the frame and stops
 * once the timer is <= 0, so a T-second timer runs ceil(T * 2^32 / dt_raw) - 1 frames
 * (60 s -> 600, 180 s -> 1800).
 */
function timerFrames(seconds) {
    return Math.ceil((seconds * 4294967296) / DT_RAW_Q32) - 1;
}
/** m(p) — GetMultiplier (0x77988D0). */
function pvpHpMultiplier(p, cfg) {
    return (cfg.PvpHpBaseMultiplier +
        p.petCount * cfg.PvpHpPetMultiplier +
        p.skillCount * cfg.PvpHpSkillMultiplier +
        (p.hasMount ? 1 : 0) * cfg.PvpHpMountMultiplier);
}
/**
 * The PvP parameterisation. ONE shared multiplier — the max of the two players' — lands on
 * both units' HpMax while HpMaxNoMulti keeps the raw health (regen scales on it). Spawns at
 * (0,0) vs (18,0); budget PvpMatchTimerSeconds*10 + 100 ticks (0x7798794).
 */
function setupPvp(a, b, cfg, scene) {
    const shared = Math.max(pvpHpMultiplier(a, cfg), pvpHpMultiplier(b, cfg));
    const mk = (p, isAlly, x) => scene.addUnit({
        isAlly,
        isPlayer: true,
        pos: { x, y: 0 },
        stats: { ...p.stats, hpMax: p.health * shared, hpMaxNoMulti: p.health },
        hp: p.health * shared,
        attackRange: p.attackRange,
        windupTime: p.windupTime,
        attackDuration: p.attackDuration,
        projectile: p.projectile,
        radius: p.radius,
        tag: p.tag,
    });
    return {
        scene,
        ally: mk(a, true, 0),
        enemy: mk(b, false, 18),
        maxTicks: cfg.PvpMatchTimerSeconds * 10 + 100,
        timerSeconds: cfg.PvpMatchTimerSeconds,
    };
}
/**
 * Run to completion, the way PvpCombatScene.Update (0x78520AC) does it, one Update per step:
 *   1. both players are looked up in the entity table (IsKilled is not read). A player killed in
 *      frame N is removed at the start of frame N+1, so the death is seen one Update later;
 *      whoever is missing loses, both missing = draw.
 *   2. BattleTimer (PvpMatchTimerSeconds) -= dt; at <= 0 the higher Hp/HpMax fraction wins,
 *      equal = draw, and no frame runs: 600 frames for 60 s (timerFrames).
 *   3. NextFrame, then TryActivateSkills(ally), TryActivateSkills(enemy) (PvpBattleSimulator.Step).
 * maxTicks (PvpMatchTimerSeconds*10 + 100) is only the simulator's outer safety cap.
 * src/pvp/simulate.ts PvpBattle implements the same loop for the PvP page.
 */
function runPvp(setup, skills) {
    const { scene, ally, enemy, maxTicks } = setup;
    const frames = Math.min(timerFrames(setup.timerSeconds), maxTicks);
    for (let t = 0;; t++) {
        if (ally.destroyed || enemy.destroyed) {
            const outcome = ally.destroyed && enemy.destroyed ? 'draw' : ally.destroyed ? 'p2' : 'p1';
            return { outcome, ticks: scene.tickCount };
        }
        if (t >= frames)
            break;
        scene.tick();
        skills?.tryAutoActivate(scene, true);
        skills?.tryAutoActivate(scene, false);
    }
    const fa = ally.hp / ally.stats.hpMax;
    const fb = enemy.hp / enemy.stats.hpMax;
    return { outcome: fa > fb ? 'p1' : fb > fa ? 'p2' : 'draw', ticks: scene.tickCount };
}
/**
 * Drives waves the way the PvE battle models do. After every frame the model counts the units
 * still in the entity table per side, skill summons excluded (CombatScene.GetUnitCounts
 * 0x77EC59C, IsKilled NOT read). A unit killed in frame N stays in the table until the sweep at
 * the start of frame N+1, so a death is seen one frame late: the frame after the last kill still
 * runs (projectiles in flight can land, regen ticks) before the wave counts as cleared. No ally
 * left = lost, checked before the enemy side (so a mutual last kill is a loss).
 */
class WaveRunner {
    scene;
    player;
    waves;
    skills;
    waveIdx = 0;
    delayTicks;
    spawnDistance;
    absoluteBaseX;
    interDelayTicks;
    maxTicks;
    constructor(scene, player, waves, cfg = {}, skills) {
        this.scene = scene;
        this.player = player;
        this.waves = waves;
        this.skills = skills;
        this.spawnDistance = cfg.spawnDistance ?? 15;
        this.absoluteBaseX = cfg.absoluteBaseX;
        this.delayTicks = Math.round((cfg.initialDelay ?? 2.0) * 10);
        this.interDelayTicks = Math.round((cfg.interWaveDelay ?? 0) * 10);
        this.maxTicks = cfg.maxTicks ?? 6000;
    }
    /** GetUnitCounts: units of a side still in the table, summons excluded. */
    present(isAlly) {
        let n = 0;
        for (const u of this.scene.units)
            if (u.isAlly === isAlly && !u.destroyed && !u.isSummon)
                n++;
        return n;
    }
    run() {
        const log = [];
        const closeWave = (survived) => {
            const open = log[log.length - 1];
            if (open && open.endTick < 0) {
                open.endTick = this.scene.tickCount;
                open.playerHpAfter = Math.max(0, this.player.hp);
                open.survived = survived;
            }
        };
        let waveActive = false;
        const result = (victory) => ({
            victory,
            ticks: this.scene.tickCount,
            wavesCleared: victory ? this.waves.length : Math.max(0, this.waveIdx - (waveActive ? 1 : 0)),
            playerHp: victory ? this.player.hp : Math.max(0, this.player.hp),
            waveLog: log,
            enemyProgress: victory ? 1 : this.enemyProgress(),
        });
        if (this.waves.length === 0)
            return result(true);
        for (let t = 0; t < this.maxTicks; t++) {
            if (!waveActive && this.delayTicks-- <= 0) {
                log.push({
                    startTick: this.scene.tickCount,
                    endTick: -1,
                    playerHpBefore: this.player.hp,
                    playerHpAfter: this.player.hp,
                    survived: false,
                });
                this.spawnWave(this.waves[this.waveIdx++]);
                this.delayTicks = this.interDelayTicks;
                waveActive = true;
            }
            this.scene.tick();
            // Optimal play = the game's own auto mode: activate everything ready, each tick.
            this.skills?.tryAutoActivate(this.scene, true);
            if (this.present(true) === 0) {
                closeWave(false);
                return result(false);
            }
            if (waveActive && this.present(false) === 0) {
                closeWave(true);
                waveActive = false;
                if (this.waveIdx >= this.waves.length)
                    return result(true);
            }
        }
        closeWave(false);
        return result(false);
    }
    /** Enemy HP removed so far over the whole fight's HP, counting unspawned waves as untouched. */
    enemyProgress() {
        let total = 0;
        let spawned = 0;
        this.waves.forEach((wave, i) => {
            for (const e of wave) {
                const hp = e.stats?.hpMax ?? 0;
                total += hp;
                if (i < this.waveIdx)
                    spawned += hp;
            }
        });
        let remaining = 0;
        for (const u of this.scene.alive(false))
            remaining += Math.max(0, u.hp);
        return total > 0 ? Math.min(1, Math.max(0, (spawned - remaining) / total)) : 0;
    }
    spawnWave(wave) {
        const baseX = this.absoluteBaseX ?? this.player.pos.x + this.spawnDistance;
        for (const e of wave) {
            const { offset, ...spec } = e;
            this.scene.addUnit({ ...spec, isAlly: false, pos: { x: baseX + offset.x, y: offset.y } });
        }
    }
}
exports.WaveRunner = WaveRunner;

},"engine/skills.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SkillManager = exports.PseudoRandom = exports.JITTER_B = exports.JITTER_A = exports.SKILL_EPICENTER = exports.BUFF_SKILL_TYPES = void 0;
exports.skillPhaseTicks = skillPhaseTicks;
exports.skillCycleTicks = skillCycleTicks;
exports.skillFirstCastTick = skillFirstCastTick;
exports.buffActiveTicks = buffActiveTicks;
exports.cooldownReductionForTicks = cooldownReductionForTicks;
exports.cooldownBreakpoints = cooldownBreakpoints;
exports.skillCastTimes = skillCastTimes;
exports.skillDamageCount = skillDamageCount;
const types_1 = require("engine/types.js");
/** FD6(dt): the truncated per-tick decrement of every skill timer (micro-units). */
const FD6_DT_MICRO = 99999;
/** The hardcoded initial charge (AddOrUpdateSkill, F64 raw 0x400000000 = 4.0 s). */
const INITIAL_CHARGE_MICRO = 4_000_000;
// ------------------------------------------------------------------ closed-form skill timing
// The exact tick math of SkillManager.execute + tryAutoActivate below, for the stat panels.
// A phase with timer T (micro) ends on the tick where T - k*99999 <= 0; the transition is an
// if/else-if, so a phase that starts at 0 (instant skill, zero cooldown) still costs one tick.
/** Ticks a skill phase of `seconds` lasts: max(1, ceil(round(s*1e6) / 99999)). */
function skillPhaseTicks(seconds) {
    return Math.max(1, Math.ceil(Math.round(seconds * 1e6) / FD6_DT_MICRO));
}
/** Steady-state cast period in ticks: the active phase, then the cooldown (CDR applied). */
function skillCycleTicks(cooldownSeconds, activeDurationSeconds) {
    return skillPhaseTicks(activeDurationSeconds) + skillPhaseTicks(cooldownSeconds);
}
/** Tick (1-based, cast happens after that tick's scene step) of the first cast: the 4.0 s charge. */
function skillFirstCastTick() {
    return Math.ceil(INITIAL_CHARGE_MICRO / FD6_DT_MICRO);
}
/**
 * Ticks during which an activated buff's Damage/Health is on the units: the totals are written
 * at the start of each tick (execute), so the activation tick itself is not buffed and the tick
 * on which the active timer runs out is not either: phaseTicks - 1.
 */
function buffActiveTicks(activeDurationSeconds) {
    return skillPhaseTicks(activeDurationSeconds) - 1;
}
/**
 * Smallest cooldown reduction (fraction) at which the cooldown phase of `baseCooldown` costs at
 * most `ticks` ticks: the inverse of skillPhaseTicks(baseCooldown * (1 - r)). NaN if unreachable.
 */
function cooldownReductionForTicks(baseCooldown, ticks) {
    if (baseCooldown <= 0 || ticks < 1)
        return NaN;
    const ok = (r) => skillPhaseTicks(baseCooldown * (1 - r)) <= ticks;
    if (ok(0))
        return 0;
    if (!ok(1))
        return NaN;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (ok(mid))
            hi = mid;
        else
            lo = mid;
    }
    return hi;
}
/**
 * The current row plus the next `count` cooldown breakpoints above reduction `fromR`: every
 * whole tick shaved off the cooldown phase is one step, nothing in between changes the timing.
 */
function cooldownBreakpoints(baseCooldown, activeDuration, fromR, count = 5) {
    const row = (reduction, cooldownTicks) => {
        const cycleTicks = skillPhaseTicks(activeDuration) + cooldownTicks;
        return { reduction, cooldownTicks, cycleTicks, castsPerMinute: 600 / cycleTicks };
    };
    const c0 = skillPhaseTicks(baseCooldown * (1 - fromR));
    const out = [row(fromR, c0)];
    for (let c = c0 - 1; c >= 1 && out.length <= count; c--) {
        const r = cooldownReductionForTicks(baseCooldown, c);
        if (!(r < 1))
            break;
        out.push(row(r, c));
    }
    return out;
}
/** Cast times (seconds) inside a battle of `seconds`, exact tick math, 0.1 s per tick. */
function skillCastTimes(battleSeconds, cooldownSeconds, activeDurationSeconds, max = 1000) {
    const out = [];
    const end = Math.round(battleSeconds * 10);
    const period = skillCycleTicks(cooldownSeconds, activeDurationSeconds);
    for (let t = skillFirstCastTick(); t <= end && out.length < max; t += period)
        out.push(t / 10);
    return out;
}
/**
 * Skill types that spawn nothing and buff the caster's side instead (SkillBuilder has no builder).
 * SkillBuilder.IsBuff (0x7C807FC, build 2026_11_16_09_55) is the CombatSkill bit mask 0x803043:
 * enum values 0, 1, 6, 12, 13 and 23 (InfiniteRenewal, new in that build); GetSkillStatBuffs
 * (0x7C87190) returns Damage and Health for exactly the same set.
 */
exports.BUFF_SKILL_TYPES = new Set(['Meat', 'Morale', 'Berserk', 'Buff', 'HigherMorale', 'InfiniteRenewal']);
const BUFF_SKILLS = exports.BUFF_SKILL_TYPES;
/**
 * Where each skill's damage is centered and how it is delivered, from its SkillBuilder (RVAs in
 * spawnEffects below). "the enemies" = CreateSkillEffectEntities' center (0x77F1900): the mean
 * Position of the opposite non-summon units with |x - player.x| < 10, else player + 10 forward.
 * Area damage hits units whose center is inside the radius, on the pulse or the final pulse
 * (HandleAreaProjectiles 0x77F3840: Timer += dt, final pulse when Timer > Duration).
 */
exports.SKILL_EPICENTER = {
    Arrows: '3 arcing shots from 12 behind you, at each enemy',
    Shuriken: '5 arcing shots from 12 behind you, at each enemy',
    Shout: 'area r10 at 5 in front of you, a pulse every 1.5/8 s for 1.5 s',
    Meteorite: '5 areas r5 around the enemies, each lands after 1 s + a random 0 to 1 s',
    Stampede: 'area r3 from 15 behind you, runs forward at 8/s, a pulse every 0.25 s for 8 s',
    Thorns: 'area r3 on the enemies, a pulse every 0.5 s, then a final hit 1.5 s after the cast',
    Bomb: 'area r4 on the enemies, lands after 1 s',
    Worm: 'area r4 on the enemies, lands after 0.1 s',
    Lightning: '5 areas r3 around the enemies, each lands after a random 0 to 0.5 s',
    RainOfArrows: 'area r6 on the enemies, a pulse every 0.2 s after a 1 s delay, ends 4 s after the cast',
    StrafeRun: 'area r3 on the enemies, a pulse every 0.25 s for 1 s',
    CannonBarrage: '3 areas r6 around the enemies, each lands after 1 s + a random 0 to 0.5 s',
    Drone: 'a drone from 10 behind you that flies in and shoots for its duration',
    DeathStar: 'a beam on the enemies that tracks them, 8 column hits (width 1.6 each side) every 0.3 s after 0.8 s',
    Stomp: 'area r6 on the enemies, 4 hits at 0.8, 1.2, 1.5 and 1.8 s (40%, then 20% each)',
    GhostRush: '3 areas r6 on the enemies, each lands 1 s after a 0, 0.2 or 0.4 s delay',
    RisingBlades: '3 areas r4 on the enemies (0.5 apart), each lands 0.5 s after a 0, 0.2 or 0.4 s delay',
    GiantForge: 'area r50 on the enemies, lands after 0.75 s',
    FiringSquad: '12 shots that follow you and each hit your target (else the nearest enemy), from 0.9 s, 0.12 s apart',
    BarrelRoll: '3 barrels rolling at 12.5/s from 15 behind the enemies, each hits every enemy it passes once',
    EternalLeaves: '8 areas r50 on the enemies, landing from 1.1 s, 0.47 s apart',
};
/**
 * GetSkillDamageCount (0x7C8088C, build 2026_11_16_09_55: a table for enum values 2..26, else 1):
 * how many pieces the skill's damage is split into. Types missing here are 1.
 */
const DAMAGE_COUNT = {
    Arrows: 3,
    Shuriken: 5,
    Shout: 8,
    Meteorite: 5,
    Lightning: 5,
    CannonBarrage: 3,
    GhostRush: 3,
    RisingBlades: 3,
    FiringSquad: 12,
    BarrelRoll: 3,
    EternalLeaves: 8,
    RainOfArrows: 15, // divided locally in the builder, not via GetSkillDamageCount
    DeathStar: 8, // divided locally in the builder (Damage / DeathStarPulses), the table says 1
};
function skillDamageCount(id) {
    return DAMAGE_COUNT[id] ?? 1;
}
/**
 * PseudoRandom (Next 0x77EE190, build 2026_10_08_09_03): a counter LCG, one instance per
 * SkillSystem, i.e. one per CombatScene (SkillSystem ctor 0x77F11A4 stores `new PseudoRandom()`
 * at +0x18; CombatScene ctor 0x77EAE68 builds the SkillSystem). The battle seed never reaches it
 * (the seed goes only to AttacksSystem's RandomPCG, 0x77F3344), so the jitter sequence is
 * identical in every battle and is shared by both sides in call order.
 *
 *   Next(a, b, c): _offset += 1; v = (_offset * a + b) & 0x7FFFFFFF  (32-bit wrap);
 *                  return F64.Ratio(v % c, c)  (Q32.32, truncated)
 *
 * Every call site passes c = 10000 and one of two constant pairs (see JITTER_A / JITTER_B).
 */
exports.JITTER_A = [1103515245, 12345];
exports.JITTER_B = [2003515245, 32425];
const JITTER_C = 10000;
const TWO_32 = 4294967296;
class PseudoRandom {
    offset = 0;
    next(a = exports.JITTER_A[0], b = exports.JITTER_A[1], c = JITTER_C) {
        this.offset = (this.offset + 1) | 0;
        const v = (Math.imul(this.offset, a) + b) & 0x7fffffff;
        return Math.floor(((v % c) * TWO_32) / c) / TWO_32;
    }
}
exports.PseudoRandom = PseudoRandom;
/** Q32.32 truncation of a non-negative value (F64 division by an int truncates). */
const q32 = (x) => Math.floor(x * TWO_32) / TWO_32;
class SkillManager {
    skills = [];
    rand = new PseudoRandom();
    initialChargeMicro;
    /** initialChargeSeconds exists for the debug panel; the game's value is 4.0, always. */
    constructor(initialChargeSeconds) {
        this.initialChargeMicro =
            initialChargeSeconds !== undefined ? Math.round(initialChargeSeconds * 1e6) : INITIAL_CHARGE_MICRO;
    }
    addSkill(spec) {
        this.skills.push({
            ...spec,
            isActive: false,
            isOnCooldown: true, // startWithCooldown: always true in both modes
            timerMicro: this.initialChargeMicro,
            cooldownMicro: Math.round(spec.cooldown * 1e6),
            activeMicro: Math.round(spec.activeDuration * 1e6),
        });
        // Dictionary order = slot order: keep the list sorted the way the game iterates it.
        this.skills.sort((a, b) => Number(b.isAlly) - Number(a.isAlly) || a.slot - b.slot);
    }
    /** The SkillSystem step: timers, then buff totals rewritten onto every unit. */
    execute(scene) {
        for (const sk of this.skills) {
            if (sk.isActive || sk.isOnCooldown)
                sk.timerMicro -= FD6_DT_MICRO;
            if (sk.timerMicro <= 0) {
                if (sk.isActive) {
                    // The active phase just ended: the cooldown starts NOW, not at cast.
                    sk.isActive = false;
                    sk.isOnCooldown = true;
                    sk.timerMicro = sk.cooldownMicro;
                }
                else if (sk.isOnCooldown) {
                    sk.isOnCooldown = false;
                    sk.timerMicro = 0;
                }
            }
        }
        this.applyBuffs(scene, true);
        this.applyBuffs(scene, false);
    }
    /** The game's auto mode / PvP TryActivateSkills: activate everything ready, slot order. */
    tryAutoActivate(scene, isAlly) {
        for (const sk of this.skills) {
            if (sk.isAlly === isAlly && !sk.isActive && !sk.isOnCooldown)
                this.activate(scene, sk);
        }
    }
    /** Ready right now (for visualizer state). */
    snapshot() {
        return this.skills.map((sk) => ({
            id: sk.id,
            isAlly: sk.isAlly,
            state: sk.isActive ? 'active' : sk.isOnCooldown ? 'cooldown' : 'ready',
            secondsLeft: Math.max(0, sk.timerMicro) / 1e6,
            phaseSeconds: (sk.isActive ? sk.activeMicro : sk.isOnCooldown ? Math.max(sk.cooldownMicro, sk.timerMicro) : 0) / 1e6,
            damage: sk.damage,
            health: sk.health,
            isBuff: BUFF_SKILLS.has(sk.id),
        }));
    }
    activate(scene, sk) {
        if (sk.isActive || sk.isOnCooldown)
            return;
        sk.isActive = true;
        sk.timerMicro = sk.activeMicro;
        this.spawnEffects(scene, sk);
        // Buff totals recompute immediately; the Hp grant lands now, the dmg buff next tick.
        if (BUFF_SKILLS.has(sk.id) && sk.health > 0) {
            const hpBuff = this.buffTotals(sk.isAlly).hp;
            for (const u of scene.units) {
                if (u.destroyed || u.isSummon || u.isAlly !== sk.isAlly)
                    continue;
                u.stats.hpMax = u.baseHpMax + hpBuff;
                u.stats.hpMaxNoMulti = u.baseHpMaxNoMulti + hpBuff;
                const before = u.hp;
                u.hp = Math.min(u.hp + sk.health, u.stats.hpMax);
                scene.emit({
                    targetId: u.id, attackerId: u.id, dmg: u.hp - before, heal: true,
                    source: 'buff', skillId: sk.id, x: u.pos.x + u.com.x, y: u.pos.y + u.com.y,
                });
            }
        }
    }
    buffTotals(isAlly) {
        let dmg = 0;
        let hp = 0;
        for (const sk of this.skills) {
            if (sk.isAlly !== isAlly || !sk.isActive || !BUFF_SKILLS.has(sk.id))
                continue;
            dmg += sk.damage;
            hp += sk.health;
        }
        return { dmg, hp };
    }
    applyBuffs(scene, isAlly) {
        const { dmg, hp } = this.buffTotals(isAlly);
        // Display only (CombatStatsVec.buffParts): which buff added how much of dmg.
        let parts;
        if (dmg !== 0) {
            parts = {};
            for (const sk of this.skills) {
                if (sk.isAlly !== isAlly || !sk.isActive || !BUFF_SKILLS.has(sk.id) || sk.damage === 0)
                    continue;
                parts[sk.id] = (parts[sk.id] ?? 0) + sk.damage;
            }
        }
        for (const u of scene.units) {
            if (u.destroyed || u.isSummon || u.isAlly !== isAlly)
                continue;
            u.stats.dmg = u.baseDmg + dmg;
            u.stats.buffParts = parts;
            u.stats.hpMax = u.baseHpMax + hp;
            u.stats.hpMaxNoMulti = u.baseHpMaxNoMulti + hp;
            if (u.hp > u.stats.hpMax)
                u.hp = u.stats.hpMax; // downward clamp only
        }
    }
    // ------------------------------------------------------------------ effect builders
    spawnEffects(scene, sk) {
        if (BUFF_SKILLS.has(sk.id))
            return; // buffs spawn nothing
        const fwd = sk.isAlly ? 1 : -1;
        // Entities.TryGetPlayer(isAlly) (CreateSkillEffectEntities 0x77F1900): the side's player
        // entity by id, still found while killed and not yet swept; no player, no effect.
        const player = scene.units.find((u) => !u.destroyed && u.isAlly === sk.isAlly && u.isPlayer);
        if (!player)
            return;
        const px = player.pos.x;
        const py = player.pos.y;
        const center = this.enemyCenter(scene, sk.isAlly, px, py, fwd);
        // The two constant pairs, as each builder passes them (JITTER_A first, then JITTER_B).
        const rA = () => this.rand.next(exports.JITTER_A[0], exports.JITTER_A[1]);
        const rB = () => this.rand.next(exports.JITTER_B[0], exports.JITTER_B[1]);
        /** The skill's damage snapshot: Dmg only, everything else neutral (no crit ever). */
        const stats = (dmg) => ({ ...(0, types_1.defaultStats)(), dmg });
        const perHit = sk.damage / skillDamageCount(sk.id);
        const aoe = (pos, radius, dmg, opts) => scene.addAreaProjectile({
            followSource: opts.followSource,
            pulsesRemaining: opts.pulsesRemaining,
            retargetOnImpact: opts.retargetOnImpact,
            shotIndex: opts.shotIndex,
            trackSpeed: opts.trackSpeed,
            hitOnPass: opts.hitOnPass,
            columnHit: opts.columnHit,
            pos: { ...pos },
            vel: opts.vel ?? { x: 0, y: 0 },
            radius,
            isAllied: sk.isAlly,
            ownerId: opts.ownerId ?? player.id,
            duration: opts.duration ?? 1.0,
            hasPulse: opts.hasPulse ?? false,
            pulseDuration: opts.pulse ?? 0,
            hasFinalPulse: opts.finalPulse ?? false,
            srcStats: stats(dmg),
            timer: opts.timer ?? 0,
            pulseTimer: opts.pulseTimer ?? 0,
            skillId: sk.id,
        });
        // Builders: SkillBuilder.* in build 2026_10_08_09_03 (RVAs in docs/combat-model.md).
        switch (sk.id) {
            case 'Arrows':
            case 'Shuriken': {
                // Arrows 0x77EDAB0 / Shurikens 0x77F0A90: n ballistic shots (speed 20, hit radius
                // 0.4) from playerPos + (-12*fwd, 2), round-robin over EVERY opposite unit still
                // in the entity table (summons and units killed this tick included: the filter is
                // only IsAlly != caster), aimed at Position + CenterOfMass. Per shot: r1 (pair A),
                // r2 (pair B); jitter x = (2*r1-1)*4*s, y = (2*r2-1)*2, where s = -fwd for Arrows
                // and s = +fwd for Shurikens (the two builders differ only there).
                const n = skillDamageCount(sk.id);
                const targets = scene.units.filter((u) => !u.destroyed && u.isAlly !== sk.isAlly);
                if (!targets.length)
                    return;
                const s = sk.id === 'Arrows' ? -fwd : fwd;
                const bx = px - 12 * fwd;
                const by = py + 2;
                for (let i = 0; i < n; i++) {
                    const t = targets[i % targets.length];
                    const r1 = rA();
                    const r2 = rB();
                    const p0 = { x: bx + (2 * r1 - 1) * 4 * s, y: by + (2 * r2 - 1) * 2 };
                    this.fireBallistic(scene, sk, player.id, p0, t, perHit, 20, q32(0.4));
                }
                return;
            }
            case 'Shout':
                // 0x77F075C: playerPos + (5*fwd, 0), r=10, Duration 3/2, pulse every Duration/8.
                aoe({ x: px + 5 * fwd, y: py }, 10, perHit, { hasPulse: true, pulse: 1.5 / 8, duration: 1.5 });
                return;
            case 'Meteorite':
                // 0x77F0308: per meteor r1 (A), r2 (B), r3 (B); pos = center + ((2r1-1)*2*fwd, 2r2-1),
                // r=5, final pulse at Duration = 1 + r3.
                for (let i = 0; i < skillDamageCount(sk.id); i++) {
                    const r1 = rA();
                    const r2 = rB();
                    const r3 = rB();
                    const pos = { x: center.x + (2 * r1 - 1) * 2 * fwd, y: center.y + (2 * r2 - 1) };
                    aoe(pos, 5, perHit, { finalPulse: true, duration: 1.0 + r3 });
                }
                return;
            case 'Stampede':
                // 0x77EFF9C: playerPos + (-15*fwd, 0), velocity (8*fwd, 0), r=3, pulse 1/4, Duration 8.
                aoe({ x: px - 15 * fwd, y: py }, 3, sk.damage, { vel: { x: 8 * fwd, y: 0 }, hasPulse: true, pulse: 0.25, duration: 8.0 });
                return;
            case 'Thorns':
                // 0x77EFD44: center, r=3, pulse 0.5, Duration 1.0, Timer starts at -0.5, both pulse kinds.
                aoe(center, 3, sk.damage, { hasPulse: true, pulse: 0.5, duration: 1.0, timer: -0.5, finalPulse: true });
                return;
            case 'Bomb':
                // 0x77EF950: center, r=4, final pulse at 1.0.
                aoe(center, 4, sk.damage, { finalPulse: true, duration: 1.0 });
                return;
            case 'Worm':
                // 0x77EFB4C: center, r=4, final pulse at Ratio(1,10).
                aoe(center, 4, sk.damage, { finalPulse: true, duration: q32(0.1) });
                return;
            case 'Lightning':
                // 0x77EF500: per bolt r1 (A), r2 (B) for the position, then r3 (B);
                // r=3, final pulse at Duration = r3 * 1/2.
                for (let i = 0; i < skillDamageCount(sk.id); i++) {
                    const r1 = rA();
                    const r2 = rB();
                    const pos = { x: center.x + (2 * r1 - 1) * 2 * fwd, y: center.y + (2 * r2 - 1) };
                    const r3 = rB();
                    aoe(pos, 3, perHit, { finalPulse: true, duration: r3 * 0.5 });
                }
                return;
            case 'RainOfArrows':
                // 0x77EF228: center, r=6, pulse 1/5, PulseTimer starts at -1, Duration 3+1,
                // damage / FloorToInt(3 / (1/5)) = 15.
                aoe(center, 6, perHit, { hasPulse: true, pulse: q32(0.2), pulseTimer: -1.0, duration: 4.0 });
                return;
            case 'StrafeRun':
                // 0x77EEFA0: center, r=3, pulse 1/4, Duration 1.0, full damage per pulse, IsAlly from
                // the skill. Unlike every other builder it never writes UnitId (+0x64), so the area's
                // attacker (AoeDamage 0x77F54EC: TryGetUnit(UnitId)) is entity 0, the ally player,
                // whichever side cast it: a reflect off a StrafeRun hit lands on that unit.
                aoe(center, 3, sk.damage, { hasPulse: true, pulse: 0.25, duration: 1.0, ownerId: 0 });
                return;
            case 'CannonBarrage':
                // 0x77EEB4C: per ball r1 (A), r2 (B), r3 (B); pos = center + ((2r1-1)*2*fwd, 2r2-1),
                // r=6, final pulse at Duration = 1 + r3/2.
                for (let i = 0; i < skillDamageCount(sk.id); i++) {
                    const r1 = rA();
                    const r2 = rB();
                    const r3 = rB();
                    const pos = { x: center.x + (2 * r1 - 1) * 2 * fwd, y: center.y + (2 * r2 - 1) };
                    aoe(pos, 6, perHit, { finalPulse: true, duration: 1.0 + q32(r3 / 2) });
                }
                return;
            case 'Drone': {
                // 0x77EE608: a real unit at playerPos + (-10*fwd, 1): radius 0.35, Hp/HpMax 1,
                // CenterOfMass (0,0), LookDirection (0,0) until its first targeting pass, not solid,
                // not targetable, timed (ActiveDuration), MoveSpeed 4, range 4, windup 10/60,
                // AttackDuration 0.5, projectile speed 30 radius 0.2 no gravity, stats =
                // CreateSkillCombatStats(Damage). Not solid and SourceSkillEntity set, so it is
                // excluded from buffs, collisions and the enemy-center average.
                const drone = scene.addUnit({
                    isAlly: sk.isAlly,
                    pos: { x: px - 10 * fwd, y: py + 1 },
                    stats: { ...(0, types_1.defaultStats)(), dmg: sk.damage, moveSpeed: 4.0, hpMax: 1, hpMaxNoMulti: 1 },
                    hp: 1,
                    radius: 0.35,
                    centerOfMass: { x: 0, y: 0 },
                    attackRange: 4.0,
                    windupTime: q32(10 / 60), // F64.Ratio(10, 60), then FD6 (floor): 166666 micro
                    attackDuration: 0.5,
                    // UnitProjectileConfig: Speed 30, Radius Ratio(2,10), no gravity, not aiming,
                    // HandOffset (0, Ratio(23,10)), WeaponOffset (0, 0): the shot leaves 2.3 above.
                    projectile: {
                        speed: 30,
                        collisionRadius: q32(0.2),
                        affectedByGravity: false,
                        isAiming: false,
                        handOffset: { x: 0, y: q32(2.3) },
                        weaponOffset: { x: 0, y: 0 },
                    },
                    isSummon: true,
                    destroyAfter: sk.activeDuration,
                    targetable: false,
                    solid: false,
                    tag: 'Drone',
                    skillId: 'Drone',
                });
                drone.lookDir = { x: 0, y: 0 };
                return;
            }
            // ---- Builders new in build 2026_11_16_09_55 (SkillBuilder statics from .cctor 0x7C8586C,
            // all F64.Ratio, so truncated Q32.32). Every one is centered on the enemy center.
            case 'DeathStar': {
                // 0x7C8144C: one area at the center, Radius DeathStarBeamHalfWidth = Ratio(8,5),
                // ColumnHit, HasPulse, PulsesRemaining DeathStarPulses = 8, PulseDuration =
                // DeathStarBeamTime / 8 with BeamTime Ratio(12,5), PulseTimer = PulseDuration -
                // DeathStarLanding (Ratio(4,5)), Duration = Landing + BeamTime, TrackSpeed 8,
                // damage Damage / 8 per pulse (FD6 division), no final pulse.
                const landing = q32(0.8);
                const beam = q32(2.4);
                const pulse = q32(beam / 8);
                aoe(center, q32(1.6), sk.damage / 8, {
                    hasPulse: true, pulse, pulseTimer: pulse - landing, duration: landing + beam,
                    pulsesRemaining: 8, columnHit: true, trackSpeed: 8,
                });
                return;
            }
            case 'Stomp': {
                // 0x7C816D4: one CreateDelayedAreaHit per StompLandings entry (Ratio 4/5, 6/5, 3/2,
                // 9/5): center, radius 6, Duration = that landing, no delay, ShotIndex i. The first
                // carries Damage x FD6.Ratio(2,5), each other (Damage - first) / (count - 1).
                const landings = [q32(0.8), q32(1.2), q32(1.5), q32(1.8)];
                const first = sk.damage * 0.4;
                const rest = (sk.damage - first) / (landings.length - 1);
                landings.forEach((d, i) => aoe(center, 6, i === 0 ? first : rest, { finalPulse: true, duration: d, shotIndex: i }));
                return;
            }
            case 'GhostRush':
                // 0x7C81B20: GetSkillDamageCount hits of Damage / count, each CreateDelayedAreaHit at
                // the center, radius 6, Duration 1, delay Ratio(1,5) x i (Timer starts at -delay).
                for (let i = 0; i < skillDamageCount(sk.id); i++) {
                    aoe(center, 6, perHit, { finalPulse: true, duration: 1.0, timer: -q32(0.2) * i });
                }
                return;
            case 'RisingBlades': {
                // 0x7C81D7C: count hits of Damage / count at center + ((i - count/2) x 0.5, 0), radius
                // 4, Duration 0.5, delay Ratio(1,5) x i.
                const n = skillDamageCount(sk.id);
                for (let i = 0; i < n; i++) {
                    const pos = { x: center.x + (i - (n >> 1)) * 0.5, y: center.y };
                    aoe(pos, 4, perHit, { finalPulse: true, duration: 0.5, timer: -q32(0.2) * i });
                }
                return;
            }
            case 'GiantForge':
                // 0x7C82064: one CreateDelayedAreaHit, center, radius 50, Duration Ratio(3,4), full Damage.
                aoe(center, 50, sk.damage, { finalPulse: true, duration: q32(0.75) });
                return;
            case 'EternalLeaves': {
                // 0x7C8258C: count hits of Damage / count, radius 50 at the center, Duration =
                // FirstLeafArrival (Ratio(11,10)) + i x (LastLeafArrival (Ratio(159,100)) - First) /
                // Max(1, count - 1), delay EternalLeavesWaveInterval (Ratio(2,5)) x i.
                const n = skillDamageCount(sk.id);
                const firstLeaf = q32(1.1);
                const spacing = q32((q32(1.59) - firstLeaf) / Math.max(1, n - 1));
                for (let i = 0; i < n; i++) {
                    aoe(center, 50, perHit, { finalPulse: true, duration: firstLeaf + spacing * i, timer: -q32(0.4) * i });
                }
                return;
            }
            case 'FiringSquad': {
                // 0x7C821F4: count shots of Damage / count, each an area at the player's Position with
                // FollowSource, RetargetOnImpact, HasFinalPulse, radius 0 and Duration =
                // WeaponBarrage.GetShotTime(count, i) (0x7C8244C): ArrivalInterval Ratio(1,20) x
                // (Max(1, count) - 1) + FlightDuration Ratio(1,4) + Ratio(1,10) + ShotInterval
                // Ratio(3,25) x i. The hit itself is RetargetedSkillDamage (scene.ts).
                const n = skillDamageCount(sk.id);
                const base = q32(0.05) * (Math.max(1, n) - 1) + q32(0.25) + q32(0.1);
                for (let i = 0; i < n; i++) {
                    aoe({ x: px, y: py }, 0, perHit, {
                        finalPulse: true, duration: base + q32(0.12) * i,
                        followSource: true, retargetOnImpact: true, shotIndex: i,
                    });
                }
                return;
            }
            case 'BarrelRoll': {
                // 0x7C82834: BarrelRollBarrels = 3 barrels of Damage / 3, each at center -
                // ((BarrelRollSpeed x BarrelRollArrival + BarrelRollSpacing x i) x fwd, 0) with Velocity
                // (Speed x fwd, 0), Speed Ratio(25,2), Arrival Ratio(6,5), Spacing Ratio(13,5),
                // Duration BarrelRollDuration Ratio(13,5), Timer 0, radius 1, HitOnPass, no pulse.
                const speed = q32(12.5);
                const lead = q32(speed * q32(1.2));
                for (let i = 0; i < 3; i++) {
                    const back = lead + q32(2.6) * i;
                    aoe({ x: center.x - back * fwd, y: center.y }, 1, sk.damage / 3, {
                        vel: { x: speed * fwd, y: 0 }, duration: q32(2.6), hitOnPass: true, shotIndex: i,
                    });
                }
                return;
            }
            default:
                return; // unknown skill: no effect rather than a guess
        }
    }
    /**
     * CreateSkillEffectEntities (0x77F1900): the average Position (not center of mass) of the
     * opposite non-summon units with |x - player.x| < 10, over every unit still in the entity
     * table (a unit killed this tick still counts); none in reach = playerPos + (10*fwd, 0).
     */
    enemyCenter(scene, isAlly, playerX, playerY, fwd) {
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (const u of scene.units) {
            if (u.destroyed || u.isSummon || u.isAlly === isAlly)
                continue;
            if (Math.abs(u.pos.x - playerX) < 10) {
                sx += u.pos.x;
                sy += u.pos.y;
                n++;
            }
        }
        if (!n)
            return { x: playerX + 10 * fwd, y: playerY };
        return { x: sx / n, y: sy / n };
    }
    fireBallistic(scene, sk, ownerId, p0, target, dmg, speed, radius) {
        const tx = target.pos.x + target.com.x;
        const ty = target.pos.y + target.com.y;
        const dx = tx - p0.x;
        const dy = ty - p0.y;
        // GetBallisticStartDirection 0x77EE220 / GetBallisticAngle 0x77F665C, with Gravity.Y =
        // Ratio(-981, 100) and dy' = start.y - end.y: a = Atan2(g*dx, v^2 - Sqrt(v^4 - g*(g*dx^2 +
        // 2*dy'*v^2))), direction (-Sin a, Cos a). Written with g = +9.81 and dy = end - start it is
        // the same angle; dx = 0 gives straight up or down, exactly as the game's Atan2 does.
        const g = 9.81;
        const v2 = speed * speed;
        const disc = v2 * v2 - g * (g * dx * dx + 2 * dy * v2);
        let dirX;
        let dirY;
        if (disc < 0) {
            // Fixed64.Sqrt (0x6DCAF18) of a negative calls FixedUtil.InvalidArgument, whose default
            // handler (FixedUtil .cctor 0x712A850) throws ArgumentException. Nothing on the way up
            // catches it: SkillSystem.ActivateSkill 0x77F12F8, CombatScene.ActivateSkill 0x77E8228,
            // ActivateSkillAction.Execute 0x77E7F24, ModelUtil.RunAction 0x4793448, and on PvP
            // TryActivateSkills 0x7852318 -> Step -> RunToCompletion 0x78526A4 ->
            // StartLocalPvpBattle 0x3EB4A10 only have finally blocks that rethrow (PvP never sends
            // PvpReplayStartAction). The configs never reach it: shots start at most 16 behind the
            // caster, targets are at most 15 + 3 formation columns away (main battle 12 enemies,
            // dungeons 10, PvP 18 apart, missions carry no skills), dx <= 34, while v = 20 reaches
            // dx 34 up to a 6.2 height gap. Only a debug spawn override gets here; a straight shot
            // keeps that simulation going.
            const d = Math.sqrt(dx * dx + dy * dy) || 1;
            dirX = dx / d;
            dirY = dy / d;
        }
        else {
            const theta = Math.atan2(v2 - Math.sqrt(disc), g * dx);
            dirX = Math.cos(theta);
            dirY = Math.sin(theta);
        }
        scene.projectiles.push({
            id: -1 - scene.projectiles.length, // ids only need uniqueness within the list
            pos: { ...p0 },
            vel: { x: dirX * speed, y: dirY * speed },
            radius,
            speed,
            isAllied: sk.isAlly,
            gravity: true,
            ownerId,
            collidedWith: -1,
            srcStats: { ...(0, types_1.defaultStats)(), dmg },
            destroyed: false,
            skillId: sk.id,
        });
    }
}
exports.SkillManager = SkillManager;

},"engine/skillYield.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.skillYieldPerCast = skillYieldPerCast;
/**
 * Skill yield: how much of a damage skill's Damage one static target actually receives per cast.
 *
 * The answer is not the library's hit count: Rain of Arrows divides its damage by 15 but only
 * pulses 10 times in its 4 s life (pulse every 3 ticks from a -1 s start), the Drone flies in from
 * 10 units behind the player before its first shot and fires on its own windup/duration timer,
 * Stampede sweeps through the target for as many pulses as its phase allows, and so on. Rather
 * than re-deriving each builder's constants here, the yield is MEASURED by running the engine's
 * own builders (SkillManager.spawnEffects, CombatScene) against one dummy: a deterministic mini
 * battle, memoized per (skill, active duration, distance). Skill damage never crits and carries no
 * lifesteal, and the dummy has no dodge/block, so the result is a pure geometry/timing factor.
 */
const scene_1 = require("engine/scene.js");
const skills_1 = require("engine/skills.js");
/** Casts averaged per measurement: samples the skills' PseudoRandom jitter sequence. */
const CASTS = 20;
/** Unit radius the scene gives player and dummy (CombatScene.addUnit default). */
const UNIT_RADIUS = 0.35;
const cache = new Map();
/**
 * Damage one static enemy receives per cast, as a multiple of the skill's Damage, with the
 * enemy standing where a player with `playerAttackRange` stops: just inside its weapon range.
 */
function skillYieldPerCast(id, activeDurationSeconds, playerAttackRange) {
    const distance = 2 * UNIT_RADIUS + Math.max(0, playerAttackRange) - 1e-3;
    const key = `${id}|${activeDurationSeconds}|${distance.toFixed(3)}`;
    const hit = cache.get(key);
    if (hit !== undefined)
        return hit;
    const mgr = new skills_1.SkillManager();
    const scene = new scene_1.CombatScene({ seed: 1, skillSystem: (s) => mgr.execute(s) });
    scene.addUnit({
        isAlly: true, isPlayer: true, pos: { x: 0, y: 0 }, radius: UNIT_RADIUS,
        stats: { hpMax: 1, hpMaxNoMulti: 1, dmg: 0, moveSpeed: 0 },
        attackRange: -1e9, windupTime: 0.5, attackDuration: 1.5,
    });
    const dummy = scene.addUnit({
        isAlly: false, pos: { x: distance, y: 0 }, radius: UNIT_RADIUS,
        stats: { hpMax: 1e18, hpMaxNoMulti: 1e18, dmg: 0, moveSpeed: 0 },
        attackRange: -1e9, windupTime: 0.5, attackDuration: 1.5,
    });
    // A short cooldown: casts overlap freely, damage is linear in the casts.
    const cooldown = 1;
    mgr.addSkill({ id, slot: 0, isAlly: true, damage: 1, health: 0, cooldown, activeDuration: activeDurationSeconds });
    const lastCast = (0, skills_1.skillFirstCastTick)() + (CASTS - 1) * (0, skills_1.skillCycleTicks)(cooldown, activeDurationSeconds);
    // Every builder's effect is over well within a minute of its cast.
    const ticks = lastCast + Math.round(activeDurationSeconds * 10) + 600;
    let casts = 0;
    let dealt = 0;
    for (let t = 0; t < ticks; t++) {
        scene.tick();
        for (const e of scene.tickEvents) {
            if (e.targetId === dummy.id && e.source === 'skill' && e.skillId === id && !e.dodged && !e.blocked)
                dealt += e.dmg;
        }
        if (casts < CASTS && mgr.snapshot()[0].state === 'ready') {
            mgr.tryAutoActivate(scene, true);
            casts++;
        }
    }
    const yieldPerCast = casts ? dealt / casts : 0;
    cache.set(key, yieldPerCast);
    return yieldPerCast;
}

},"engine/mapStats.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.contextBonus = contextBonus;
exports.playerCombatStats = playerCombatStats;
exports.playerUnitSpec = playerUnitSpec;
exports.skillSpecs = skillSpecs;
function contextBonus(agg, context) {
    const cb = agg.contextBonuses;
    if (!cb || !context || context === 'main')
        return { dmg: 0, hp: 0 };
    if (context === 'mission')
        return cb.mission;
    if (context === 'clanWar')
        return cb.clanWar;
    if (context === 'league')
        return cb.league;
    return cb.dungeon[context.split(':')[1]];
}
/**
 * The context node's factor on the final Damage / Health.
 *
 * The mission, clan war and dungeon nodes are CLAN tech nodes (Damage/Health Multiplier), which
 * GuildTechTreeHelpers.ToClanLayer (0x78227C8) moves to StatLayer.ClanTechTree: their own layer,
 * so they compound, `x (1 + ctx)`. LeagueBattleDamage/Health only exists as a PERSONAL node
 * definition (TechNodesLibrary: Layer None, Condition InLeagueBattle), and Layer None is where the
 * DamageMulti/HealthMulti substat pool lives, so it adds to that pool:
 * `(1 + substats + league) / (1 + substats)`. No shipped tree carries a league node today.
 */
function contextFactor(agg, context, ctx, pool) {
    if (context === 'league')
        return (1 + pool + ctx) / (1 + pool);
    return 1 + ctx;
}
function playerCombatStats(agg, context) {
    const ctx = contextBonus(agg, context);
    const hpFactor = contextFactor(agg, context, ctx.hp, agg.secondaryHealthMulti ?? 0);
    const dmgFactor = contextFactor(agg, context, ctx.dmg, agg.secondaryDamageMulti ?? 0);
    return {
        hpMax: agg.totalHealth * hpFactor,
        hpMaxNoMulti: agg.totalHealth * hpFactor,
        dmg: agg.totalDamage * dmgFactor,
        moveSpeed: 2.0 * (1 + (agg.moveSpeed ?? 0)),
        criticalChance: agg.criticalChance,
        criticalMulti: agg.criticalDamage,
        blockChance: agg.blockChance,
        dodgeChance: 0,
        healthRegen: agg.healthRegen,
        lifeSteal: agg.lifeSteal,
        doubleDamageChance: agg.doubleDamageChance,
        attackSpeedMulti: agg.attackSpeedMultiplier,
        reflectChance: agg.reflectChance ?? 0,
        criticalDamageReduction: agg.criticalDamageReduction ?? 0,
        nthAttackDamageMulti: agg.nthAttackDamageMulti ?? 0,
    };
}
/** The player's UnitSpec for a main battle / dungeon / mission (no PvP HP multiplier). */
function playerUnitSpec(agg, pos = { x: 0, y: 0 }, context) {
    return {
        isAlly: true,
        isPlayer: true,
        pos,
        stats: playerCombatStats(agg, context),
        // The weapon's range runs through the stat pipeline (StatType AttackRange). The
        // PlayerAttackRange node is Additive in Layer None, so it adds world units:
        // (weaponRange + bonus), e.g. melee 0.3 + 3 at clan max, not 0.3 * 4.
        attackRange: (agg.weaponAttackRange || 0.3) + (agg.attackRangeBonus ?? 0),
        windupTime: agg.weaponWindupTime || 0.5,
        attackDuration: agg.weaponAttackDuration || 1.5,
        // hasProjectile already follows SetUnitWeapon on the combat (skinned) weapon row:
        // IsRanged and ProjectileId >= 0. Without it the hit lands at once at any range.
        projectile: agg.hasProjectile
            ? {
                speed: agg.projectileSpeed || 15,
                collisionRadius: agg.projectileRadius || 0.2,
                affectedByGravity: agg.projectileAffectedByGravity ?? false,
                isAiming: !!agg.isAiming,
                handOffset: { ...(agg.weaponHandOffset ?? { x: 0, y: 0 }) },
                weaponOffset: { ...(agg.weaponMuzzleOffset ?? { x: 0, y: 0 }) },
            }
            : undefined,
        tag: 'player',
        nthAttackInterval: agg.nthAttackInterval,
    };
}
/**
 * Resolve the equipped skills into engine SkillSpecs with the verified layer math:
 * damage = base * (1 + DamageMulti substats) * skillDamageMultiplier
 * health = base * (1 + HealthMulti substats) * skillHealthMultiplier
 * cooldown = Cooldown * (1 - skillCooldownReduction)
 */
function skillSpecs(agg, equipped, skillLibrary, isAlly = true) {
    const dmgCommon = 1 + (agg.secondaryDamageMulti ?? 0);
    const hpCommon = 1 + (agg.secondaryHealthMulti ?? 0);
    const cdr = 1 - (agg.skillCooldownReduction ?? 0);
    const out = [];
    equipped.forEach((sk, slot) => {
        const cfg = skillLibrary[sk.id];
        if (!cfg || sk.level <= 0)
            return;
        // Level is 0-based in the game (Lv.N reads index N-1); each array is indexed on its own and
        // out of range reads 0 (GetDamage 0x7853230 / GetHealth 0x78532E4). Meat has no damage
        // array but a health one, so a shared clamped index would zero its heal.
        const idx = sk.level - 1;
        const at = (a) => (a && idx >= 0 && idx < a.length ? a[idx] : 0);
        out.push({
            id: cfg.Type ?? sk.id,
            slot,
            isAlly,
            damage: at(cfg.DamagePerLevel) * dmgCommon * agg.skillDamageMultiplier,
            health: at(cfg.HealthPerLevel) * hpCommon * agg.skillHealthMultiplier,
            cooldown: cfg.Cooldown * cdr, // no floor in the game
            activeDuration: cfg.ActiveDuration ?? 0,
        });
    });
    return out;
}

},"engine/enemies.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TEST_DUMMY_FLOOR_FRACTION = exports.TEST_DUMMY_HIT_FRACTION = exports.DEFAULT_WEAPON = void 0;
exports.realAgeScale = realAgeScale;
exports.mainBattleDifficultyCount = mainBattleDifficultyCount;
exports.mainBattleDifficultyMultipliers = mainBattleDifficultyMultipliers;
exports.mainBattleWaveSpecs = mainBattleWaveSpecs;
exports.testDummySpec = testDummySpec;
exports.hammerThiefSpec = hammerThiefSpec;
exports.dungeonWaveSpecs = dungeonWaveSpecs;
exports.resolveMissionLevelScaling = resolveMissionLevelScaling;
exports.missionLevelMultiplier = missionLevelMultiplier;
exports.missionEnemyStats = missionEnemyStats;
exports.calculateMissionPower = calculateMissionPower;
exports.missionWaveSpecs = missionWaveSpecs;
/**
 * Enemy builders — the REAL scaling formulas from the binary, replacing the old engine's
 * cancelling magic numbers (x50 fixed-point patch and x0.02 "calibration").
 *
 *   main battle (MainBattleBalancing, 0x7824548 / 0x78245F0 in 2026_10_27_09_45):
 *     hp  = AgeScaling[age].Health * pow(EnemyHpDifficultyMulti, difficultyIdx)
 *     dmg = AgeScaling[age].Damage * pow(EnemyDmgDifficultyMulti, difficultyIdx)
 *           * (weapon.IsRanged ? EnemyRangedDamageMultiplier : 1)
 *     (2026_10_08_09_03 alone took the multipliers from a DifficultyScaling table)
 *   dungeons: flat Health/Damage straight from the level's library row (Hammer Thief: one
 *     hardcoded thief, see hammerThiefSpec).
 *   missions: ToInt64(Base * (float)HealthAndDamageLevelMultiplier^(level-1)), UnitCount clones.
 *
 * BattleIdx never scales stats; it only picks the wave composition. Enemies carry ONLY
 * hp/dmg (never crit/block/dodge/reflect/lifesteal/regen, speed 1.0, move 2.0).
 */
const modes_1 = require("engine/modes.js");
const rng_1 = require("engine/rng.js");
/**
 * An AgeScaling value at its REAL magnitude. Configs before 2026_08_21 store {Raw: n} at
 * x50 fixed point (70.0 -> {Raw: 3500}); from then on the plain number. Same rule as
 * BattleHelper.ageScale, without the legacy x50 output convention.
 */
function realAgeScale(v) {
    if (v && typeof v === 'object' && 'Raw' in v) {
        return Number(v.Raw) / 50;
    }
    return Number(v) || 0;
}
/** ItemId.get_DefaultWeapon (0x7835200): Age 10000, Weapon, Idx 0 (the bare-handed enemy weapon). */
exports.DEFAULT_WEAPON = { Age: 10000, Idx: 0 };
const weaponKey = (age, idx) => `{'Age': ${age}, 'Type': 'Weapon', 'Idx': ${idx}}`;
/**
 * SetUnitWeapon (0x77E8D10): AttackRange, WindUp and AttackDuration straight from the weapon row;
 * a projectile only when IsRanged and ProjectileId >= 0 (a ranged weapon without one hits
 * instantly at range, like melee). Every value comes from the WeaponLibrary / ProjectilesLibrary
 * rows; a missing row is a broken config and throws instead of using a guessed number.
 */
function weaponLoadout(age, idx, libs) {
    const weapon = libs.weaponLibrary[weaponKey(age, idx)];
    if (!weapon)
        throw new Error(`WeaponLibrary has no row ${weaponKey(age, idx)}`);
    const isRanged = weapon.IsRanged ?? weapon.AttackRange > 1.0;
    const proj = isRanged && weapon.ProjectileId !== undefined && weapon.ProjectileId >= 0
        ? libs.projectilesLibrary?.[String(weapon.ProjectileId)]
        : undefined;
    if (isRanged && weapon.ProjectileId !== undefined && weapon.ProjectileId >= 0 && !proj) {
        throw new Error(`ProjectilesLibrary has no row ${weapon.ProjectileId}`);
    }
    return {
        weaponSpriteKey: `${age}_5_${idx}`,
        attackRange: weapon.AttackRange,
        windupTime: weapon.WindupTime,
        attackDuration: weapon.AttackDuration,
        isRanged,
        projectile: proj
            ? {
                speed: proj.Speed,
                collisionRadius: proj.CollisionRadius,
                affectedByGravity: proj.AffectedByGravity,
                // IsAiming, Hand and Offset place the muzzle (ExecuteAttack 0x77F58C8).
                isAiming: !!weapon.IsAiming,
                handOffset: { x: weapon.Hand?.X ?? 0, y: weapon.Hand?.Y ?? 0 },
                weaponOffset: { x: weapon.Offset?.X ?? 0, y: weapon.Offset?.Y ?? 0 },
            }
            : undefined,
    };
}
/** Weapon + projectile of an enemy id, resolved exactly like SetupEnemies does. */
function enemyLoadout(enemyId, libs) {
    const wid = libs.enemyLibrary[String(enemyId)]?.WeaponId ?? exports.DEFAULT_WEAPON;
    return weaponLoadout(wid.Age, wid.Idx, libs);
}
/**
 * The highest main-battle difficulty index when the config carries no DifficultyScaling table.
 * Build 2026_10_27_09_45 dropped the table and went back to `Pow(Enemy*DifficultyMulti, idx)`;
 * `MainBattleBalancing.MaxDifficultyIdx` is 2 and GetNextBattleId (0x78252FC) raises the
 * difficulty only while it is <= 1, so the reachable indices are 0..2.
 */
const MAX_DIFFICULTY_IDX_WITHOUT_TABLE = 2;
/**
 * How many main-battle difficulties a build has: the length of
 * MainBattleConfig.DifficultyScaling when the build ships it (2026_10_08_09_03, `HasDifficulty(i)`
 * is `0 <= i < Count`), otherwise MaxDifficultyIdx + 1.
 */
function mainBattleDifficultyCount(config) {
    // No config loaded: no difficulties yet (callers render nothing until it arrives).
    if (!config)
        return 0;
    const table = config.DifficultyScaling;
    return table && table.length > 0 ? table.length : MAX_DIFFICULTY_IDX_WITHOUT_TABLE + 1;
}
/**
 * Total enemy HP/damage multipliers for a difficulty.
 *
 * Build 2026_10_08_09_03 read them from the DifficultyScaling table, clamping the index into
 * [0, Count-1] (`MainBattleConfig.GetDifficultyScaling`). Without the table (2026_10_27_09_45 and
 * the builds before 2026_10) the binary computes `Pow(Enemy*DifficultyMulti, idx)` in FD6
 * (MainBattleBalancing.GetEnemyHp 0x7824548, GetEnemyDmg 0x78245F0), which the table reproduced
 * for 0..2.
 */
function mainBattleDifficultyMultipliers(config, difficultyIdx) {
    const table = config?.DifficultyScaling;
    if (table && table.length > 0) {
        // GetDifficultyScaling (0x77FD084): DifficultyScaling[clamp(idx, 0, Count - 1)], by list
        // position (the row's DifficultyIdx field is not consulted).
        const clamped = Math.min(Math.max(difficultyIdx, 0), table.length - 1);
        const row = table[clamped];
        return { hp: row.HpMulti, dmg: row.DmgMulti };
    }
    const hpBase = config?.EnemyHpDifficultyMulti;
    const dmgBase = config?.EnemyDmgDifficultyMulti;
    if (typeof hpBase !== 'number' || typeof dmgBase !== 'number') {
        throw new Error('MainBattleConfig.json is not loaded');
    }
    return { hp: Math.pow(hpBase, difficultyIdx), dmg: Math.pow(dmgBase, difficultyIdx) };
}
/** One main-battle wave -> engine specs, at the real magnitudes. */
function mainBattleWaveSpecs(wave, ageScaling, difficultyIdx, mainBattleConfig, libs) {
    const multi = mainBattleDifficultyMultipliers(mainBattleConfig, difficultyIdx);
    const baseHp = realAgeScale(ageScaling.Health) * multi.hp;
    const baseDmg = realAgeScale(ageScaling.Damage) * multi.dmg;
    const rangedMulti = libs.itemBalancingConfig?.EnemyRangedDamageMultiplier;
    if (typeof rangedMulti !== 'number')
        throw new Error('ItemBalancingConfig.EnemyRangedDamageMultiplier is not loaded');
    const flat = [];
    for (const group of wave.Enemies ?? []) {
        for (let i = 0; i < group.Count; i++)
            flat.push({ id: group.Id });
    }
    const offsets = (0, modes_1.mainBattleFormation)(flat.length);
    return flat.map((e, i) => {
        const w = enemyLoadout(e.id, libs);
        const dmg = baseDmg * (w.isRanged ? rangedMulti : 1);
        return {
            offset: offsets[i],
            stats: { hpMax: baseHp, hpMaxNoMulti: baseHp, dmg },
            hp: baseHp,
            attackRange: w.attackRange,
            windupTime: w.windupTime,
            attackDuration: w.attackDuration,
            projectile: w.projectile,
            tag: `enemy:${e.id}`,
            weaponSpriteKey: w.weaponSpriteKey,
        };
    });
}
/**
 * Simulator-only "test against dummy" target, not a game unit: infinite HP, it walks at the
 * default unit move speed like every enemy (so it reaches a ranged player too), and it swings
 * the bare-handed enemy weapon (DEFAULT_WEAPON row of WeaponLibrary). Every hit takes the
 * player straight down to a quarter of HpMax (up to 75% of HpMax per hit, never below 25%), so
 * regen, lifesteal, block, dodge and reflect all stay visible for as long as the test runs.
 */
exports.TEST_DUMMY_HIT_FRACTION = 0.75;
exports.TEST_DUMMY_FLOOR_FRACTION = 0.25;
function testDummySpec(libs) {
    const w = weaponLoadout(exports.DEFAULT_WEAPON.Age, exports.DEFAULT_WEAPON.Idx, libs);
    const HUGE = 1e18;
    return {
        offset: { x: 0, y: 0 },
        stats: { hpMax: HUGE, hpMaxNoMulti: HUGE, dmg: 0 },
        hp: HUGE,
        attackRange: w.attackRange,
        windupTime: w.windupTime,
        attackDuration: w.attackDuration,
        projectile: w.projectile,
        tag: 'dummy',
        weaponSpriteKey: w.weaponSpriteKey,
        testDummy: { hitFraction: exports.TEST_DUMMY_HIT_FRACTION, floorFraction: exports.TEST_DUMMY_FLOOR_FRACTION },
    };
}
/**
 * The Hammer Thief (HammerThiefDungeonBattleModel.SetupEnemies, 0x7802464): ONE unit, no
 * weapon item, IsHammerThief set, at (player.X + 15, 0), with hardcoded combat data:
 * Radius 1.0, AttackRange 0.5 (F64.Ratio(1,2)), WindUp 0.8 (Ratio(48,60)), AttackDuration 1.5
 * (Ratio(3,2)), MoveSpeed 2.0, Hp/HpMax = Health, Dmg = Damage. It is melee.
 */
function hammerThiefSpec(row) {
    return {
        offset: { x: 0, y: 0 },
        stats: { hpMax: row.Health, hpMaxNoMulti: row.Health, dmg: row.Damage },
        hp: row.Health,
        radius: 1.0,
        attackRange: 0.5,
        // F64.Ratio(48, 60) is Q32.32-truncated (0.79999999981...), then FD6: 799999 micro.
        windupTime: Math.floor((48 * 4294967296) / 60) / 4294967296,
        attackDuration: 1.5,
        tag: 'enemy:hammerThief',
    };
}
/**
 * Dungeon waves (NormalDungeonBattleModel.SetupEnemies, 0x7802CC8): flat Health/Damage from the
 * level's row (no ranged multiplier), enemy i takes EnemyIds[i % count] where EnemyIds is
 * [EnemyId1, EnemyId2] without the negative ones (DungeonBattleLibrary.EnemyIds, 0x7801F2C), and
 * the waves are [Wave1, Wave2, Wave3] without the negative ones (0x7802070): a zero-sized wave
 * stays (it clears on its first frame). Positions: player.X + 15 plus the main-battle formation.
 * A row with no Wave fields is the Hammer Thief library: one hardcoded thief.
 */
function dungeonWaveSpecs(row, libs) {
    if (row.Wave1 === undefined)
        return [[hammerThiefSpec(row)]];
    const ids = [row.EnemyId1, row.EnemyId2].filter((id) => id !== undefined && id >= 0);
    if (ids.length === 0)
        ids.push(0);
    const counts = [row.Wave1, row.Wave2, row.Wave3].filter((c) => c !== undefined && c >= 0);
    return counts.map((count) => {
        const offsets = (0, modes_1.mainBattleFormation)(count);
        const wave = [];
        for (let k = 0; k < count; k++) {
            const id = ids[k % ids.length];
            const w = enemyLoadout(id, libs);
            wave.push({
                offset: offsets[k],
                stats: { hpMax: row.Health, hpMaxNoMulti: row.Health, dmg: row.Damage },
                hp: row.Health,
                attackRange: w.attackRange,
                windupTime: w.windupTime,
                attackDuration: w.attackDuration,
                projectile: w.projectile,
                tag: `enemy:${id}`,
                weaponSpriteKey: w.weaponSpriteKey,
            });
        }
        return wave;
    });
}
/** .NET Convert.ToInt64(double): round to nearest, ties to even. */
function toInt64(x) {
    const f = Math.floor(x);
    const diff = x - f;
    if (diff > 0.5)
        return f + 1;
    if (diff < 0.5)
        return f;
    return f % 2 === 0 ? f : f + 1;
}
/**
 * Picks the scaling source from the loaded configs: MissionDifficultyMultiplier.json when the
 * version has it, else MissionBaseConfig.HealthAndDamageLevelMultiplier. Null while neither is
 * available (still loading), so callers wait instead of guessing.
 */
function resolveMissionLevelScaling(missionBaseConfig, difficultyMultiplierLib) {
    const rows = difficultyMultiplierLib ? Object.values(difficultyMultiplierLib) : [];
    if (rows.length > 0)
        return rows;
    const legacy = missionBaseConfig?.HealthAndDamageLevelMultiplier;
    return typeof legacy === 'number' ? legacy : null;
}
/** FD6 helpers (Metaplay.Core.Math.FD6: Int128 raw, Precision 1e6). */
const FD6_ONE = 1000000n;
/** Config FD6 values are decimal literals, so rounding to the millionth recovers the raw value. */
const fd6FromConfig = (x) => BigInt(Math.round(x * 1e6));
/** FD6.op_Multiply(FD6, FD6) (0x76266FC): Int128 a.Raw * b.Raw / 1e6 (division truncates). */
const fd6Mul = (a, b) => (a * b) / FD6_ONE;
/** FD6.op_Multiply(FD6, F64) (0x76269D0 -> FD6.Mul 0x7626848): (fd6.Raw * f64.Raw) >> 32, a floor. */
const fd6MulF64 = (a, f64) => (a * BigInt(Math.round(f64 * 4294967296))) >> 32n;
/** FD6.Round (0x7627D70): q = Raw / 1e6, +1 when 2 * (Raw % 1e6) >= 1e6; returned as an integer FD6. */
const fd6RoundToInt = (raw) => {
    const q = raw / FD6_ONE;
    return 2n * (raw % FD6_ONE) >= FD6_ONE ? q + 1n : q;
};
/**
 * PlayerPowerExtensions.GetMissionLevelMultiplier (0x7CFB608, 2026_11_16_09_55 binary), FD6 raw:
 * level < 0 throws; result = FD6.One; level 0 returns One. The MissionDifficultyMultiplier rows
 * are ordered by MaxLevel (lambda 0x7CFBEA8), then for each row
 *   n = Math.Min(level, row.MaxLevel) - previousMaxLevel; n times: result = result * row.Multiplier
 * (FD6.op_Multiply, truncating each step), previousMaxLevel = row.MaxLevel, stop once
 * previousMaxLevel >= level. A level past the last MaxLevel throws ArgumentOutOfRangeException.
 * So level L multiplies once per level 1..L, each level by the multiplier of its range (no
 * "level - 1" any more).
 */
function missionLevelMultiplierFd6(ranges, level) {
    if (level < 0)
        throw new Error(`Mission level ${level} out of range`);
    let result = FD6_ONE;
    if (level === 0)
        return result;
    const sorted = [...ranges].sort((a, b) => a.MaxLevel - b.MaxLevel);
    let prev = 0;
    for (const row of sorted) {
        const m = fd6FromConfig(row.Multiplier);
        for (let n = Math.min(level, row.MaxLevel) - prev; n >= 1; n--)
            result = fd6Mul(result, m);
        prev = row.MaxLevel;
        if (prev >= level)
            return result;
    }
    throw new Error(`Mission level ${level} is past MissionDifficultyMultiplier's last MaxLevel ${prev}`);
}
/**
 * The mission level multiplier as a plain number (display only).
 *  - ranges (2026_11_16 on): GetMissionLevelMultiplier 0x7CFB608, exact FD6, see above.
 *  - number (configs up to 2026_10_27): GetMissionLevelMultiplier 0x785E6DC,
 *    Math.Pow((double)(float)HealthAndDamageLevelMultiplier, level - 1). The F64 config value goes
 *    through a FLOAT first, so 1.524 becomes 1.52400005...
 */
function missionLevelMultiplier(scaling, level) {
    if (typeof scaling === 'number')
        return Math.pow(Math.fround(scaling), level - 1);
    return Number(missionLevelMultiplierFd6(scaling, level)) / 1e6;
}
/**
 * Mission enemy Hp / Dmg (MissionCombatScene.SetupEnemies).
 *  - ranges: PlayerPowerExtensions.GetMissionEnemyStat (0x7CFBB80) =
 *    FD6.Round(FD6.FromLong(base) * GetMissionLevelMultiplier(level)), called with BaseDamage and
 *    BaseHealth and the mission level as is (SetupEnemies 0x7CA6BA8).
 *  - number (older configs): Convert.ToInt64(multiplier * Base).
 */
function missionEnemyStats(mission, level, scaling) {
    if (typeof scaling !== 'number') {
        const m = missionLevelMultiplierFd6(scaling, level);
        const stat = (base) => Number(fd6RoundToInt(fd6Mul(BigInt(base) * FD6_ONE, m)));
        return { hp: stat(mission.BaseHealth), dmg: stat(mission.BaseDamage) };
    }
    const m = missionLevelMultiplier(scaling, level);
    return { hp: toInt64(m * mission.BaseHealth), dmg: toInt64(m * mission.BaseDamage) };
}
/**
 * Suggested mission power, MissionExtensions.CalculateMissionPower.
 *
 * Ranges (2026_11_16_09_55 binary: 0x7CA8270 -> PlayerPowerExtensions.CalculateMissionPower
 * 0x7CFBC40), all FD6:
 *   m      = GetMissionLevelMultiplier(level)                                   (0x7CFB608)
 *   dmg    = FD6.Round(FD6(BaseDamage) * m * ItemBalancingConfig.PlayerPowerDamageMultiplier (F64))
 *   hp     = FD6.Round(FD6(BaseHealth) * m)
 *   power  = ((dmg + hp) * MissionPowerMultiplier * FD6(UnitCount)).UInt128      (Raw / 1e6)
 * MissionPowerMultiplier = FD6.Ratio(4, 5) = 0.8 (static ctor 0x7CFBDC8).
 *
 * Number (older configs, 2026_10_08_09_03 binary 0x780FEEC -> 0x785E79C):
 *   dmg    = Convert.ToInt64(m * BaseDamage * (double)(float)PlayerPowerDamageMultiplier)
 *   hp     = Convert.ToInt64(m * BaseHealth)
 *   power  = (long)((float)(dmg + hp) * 0.8f * (float)UnitCount)   (float32 math, truncation)
 */
function calculateMissionPower(mission, level, scaling, playerPowerDamageMultiplier) {
    if (typeof scaling !== 'number') {
        const m = missionLevelMultiplierFd6(scaling, level);
        const dmg = fd6RoundToInt(fd6MulF64(fd6Mul(BigInt(mission.BaseDamage) * FD6_ONE, m), playerPowerDamageMultiplier));
        const hp = fd6RoundToInt(fd6Mul(BigInt(mission.BaseHealth) * FD6_ONE, m));
        const sum = (dmg + hp) * FD6_ONE;
        const power = fd6Mul(fd6Mul(sum, (4n * FD6_ONE) / 5n), BigInt(mission.UnitCount ?? 0) * FD6_ONE);
        return Number(power / FD6_ONE);
    }
    const m = missionLevelMultiplier(scaling, level);
    const dmg = toInt64(m * mission.BaseDamage * Math.fround(playerPowerDamageMultiplier));
    const hp = toInt64(m * mission.BaseHealth);
    const f = Math.fround(Math.fround(Math.fround(dmg + hp) * Math.fround(0.8)) * Math.fround(mission.UnitCount ?? 0));
    return Math.trunc(f);
}
/**
 * BattleModelExtensions.GetRandomItem (0x77E8B8C): one NextF64 roll, ALWAYS consumed; the item
 * exists iff roll != 0 and roll <= chance (Q32.32 compare), and then a second draw,
 * Choice = list[NextInt(count)] with NextInt(n) = (NextUInt >> 1) % n, picks it.
 */
function randomItem(chance, possible, rng) {
    const roll = rng.nextUInt32();
    const chanceRaw = Math.round((chance ?? 0) * 4294967296);
    if (roll === 0 || roll > chanceRaw || !possible || possible.length < 1)
        return null;
    return possible[(rng.nextUInt32() >>> 1) % possible.length];
}
/**
 * Mission wave (MissionCombatScene.SetupEnemies, 0x7CA6BA8 in 2026_11_16_09_55): UnitCount clones at
 * (15, 0) + MissionFormationBuilder.GetPositions(count), Hp/Dmg from missionEnemyStats. The items
 * come from their OWN RandomPCG created from the battle seed (RandomPCG.CreateFromSeed), not from
 * the combat RNG: per unit GetRandomItems rolls weapon, helmet, armour in that order (helmets and
 * armour are cosmetic but consume draws). No weapon = ItemId.DefaultWeapon.
 *
 * `rng` must be that dedicated item stream: pass `new RandomPCG(seed)` (or the seed itself).
 */
function missionWaveSpecs(mission, level, scaling, libs, rng) {
    const itemRng = rng instanceof rng_1.RandomPCG ? rng : new rng_1.RandomPCG(rng);
    const count = mission.UnitCount;
    if (typeof count !== 'number')
        throw new Error('MissionBattleLibrary row has no UnitCount');
    const { hp, dmg } = missionEnemyStats(mission, level, scaling);
    const offsets = (0, modes_1.missionFormation)(count);
    const out = [];
    for (let i = 0; i < count; i++) {
        const weapon = randomItem(mission.ChanceToHaveWeapon, mission.PossibleWeapons, itemRng);
        const helmet = randomItem(mission.ChanceToHaveHelmet, mission.PossibleHelmets, itemRng);
        const armour = randomItem(mission.ChanceToHaveArmour, mission.PossibleArmours, itemRng);
        const w = weapon ? weaponLoadout(weapon.Item1, weapon.Item2, libs) : weaponLoadout(exports.DEFAULT_WEAPON.Age, exports.DEFAULT_WEAPON.Idx, libs);
        out.push({
            offset: offsets[i],
            stats: { hpMax: hp, hpMaxNoMulti: hp, dmg },
            hp,
            attackRange: w.attackRange,
            windupTime: w.windupTime,
            attackDuration: w.attackDuration,
            projectile: w.projectile,
            tag: 'mission',
            weaponSpriteKey: w.weaponSpriteKey,
            // Display only: the rolled helmet / armour, drawn by the battle viewer.
            cosmeticKeys: {
                helmet: helmet ? `${helmet.Item1}_0_${helmet.Item2}` : undefined,
                armour: armour ? `${armour.Item1}_1_${armour.Item2}` : undefined,
            },
        });
    }
    return out;
}

},"engine/visualSnapshot.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HIT_VISIBLE_SECONDS = void 0;
exports.sceneVisuals = sceneVisuals;
exports.describeEvent = describeEvent;
const constants_1 = require("utils/constants.js");
/** How long a hit stays on screen (seconds of battle time). */
exports.HIT_VISIBLE_SECONDS = 0.9;
function sceneVisuals(scene, skills) {
    const now = scene.tickCount;
    const effects = scene.areaProjectiles
        .filter(a => !a.destroyed)
        .map(a => ({
        id: a.id,
        skillId: a.skillId ?? 'Skill',
        x: a.pos.x,
        y: a.pos.y,
        radius: a.radius,
        vx: a.vel.x,
        isAllied: a.isAllied,
        timer: a.timer,
        duration: a.duration,
        hasPulse: a.hasPulse,
        hasFinalPulse: a.hasFinalPulse,
        pulseDuration: a.pulseDuration,
        sincePulse: a.lastPulseTick != null ? (now - a.lastPulseTick) / 10 : null,
        shotIndex: a.shotIndex,
        spawnTime: a.spawnTick != null ? a.spawnTick / 10 : undefined,
        timer0: a.spawnTick != null ? a.timer - (now - a.spawnTick) / 10 : undefined,
        columnHit: a.columnHit,
        targetId: a.targetId,
        followSource: a.followSource,
        hitOnPass: a.hitOnPass,
    }));
    const shots = scene.projectiles
        .filter(p => !p.destroyed)
        .map(p => ({ id: p.id, x: p.pos.x, y: p.pos.y, vx: p.vel.x, vy: p.vel.y, isAllied: p.isAllied, ownerId: p.ownerId, skillId: p.skillId }));
    // Side of each event's target: a unit may be gone, so fall back on the attacker's side.
    const sideOf = new Map(scene.units.map(u => [u.id, u.isAlly]));
    const hits = [];
    const cutoff = now - Math.ceil(exports.HIT_VISIBLE_SECONDS * 10);
    const ev = scene.events;
    for (let i = ev.length - 1; i >= 0 && ev[i].tick > cutoff; i--) {
        const e = ev[i];
        if (e.x == null || e.y == null)
            continue;
        const kind = e.heal ? 'heal' : e.dodged ? 'dodge' : e.blocked ? 'block'
            : e.source === 'reflect' ? 'reflect' : e.critical ? 'crit' : 'hit';
        const targetAlly = sideOf.get(e.targetId) ?? (sideOf.has(e.attackerId) ? !sideOf.get(e.attackerId) : false);
        hits.push({
            key: i,
            age: (now - e.tick) / 10,
            x: e.x,
            y: e.y,
            amount: e.dmg,
            kind,
            source: e.source ?? 'unknown',
            skillId: e.skillId,
            onAlly: targetAlly,
        });
    }
    const summons = scene.units
        .filter(u => u.isSummon && !u.destroyed)
        .map(u => ({
        id: u.id,
        skillId: u.skillId ?? u.tag ?? 'Drone',
        x: u.pos.x,
        y: u.pos.y,
        isAlly: u.isAlly,
        attacking: u.state !== 'idle',
        secondsLeft: u.destroyTimer ?? null,
    }));
    const snap = skills.snapshot();
    const buffsOf = (isAlly) => snap
        .filter(s => s.isAlly === isAlly && s.isBuff && s.state === 'active')
        .map(s => ({ skillId: s.id, damage: s.damage, health: s.health, secondsLeft: s.secondsLeft, phaseSeconds: s.phaseSeconds }));
    const units = scene.units
        .filter(u => !u.destroyed)
        .map(u => ({
        id: u.id,
        isAlly: u.isAlly,
        isPlayer: u.isPlayer,
        isSummon: u.isSummon,
        x: u.pos.x,
        y: u.pos.y,
        vx: u.vel.x,
        vy: u.vel.y,
        sign: u.sign,
        lookX: u.lookDir.x,
        lookY: u.lookDir.y,
        state: u.state,
        attackTime: u.timerMicro / 1e6,
        attackStep: (0, constants_1.attackIncRaw)(u.stats.attackSpeedMulti) / 1e6,
        windup: u.windupMicro / 1e6,
        hp: Math.max(0, u.hp),
        hpMax: u.stats.hpMax,
        radius: u.radius,
        killed: u.killed,
        tag: u.tag,
        weaponSpriteKey: u.weaponSpriteKey,
        cosmeticKeys: u.cosmeticKeys,
        skillId: u.skillId,
    }));
    return { tick: now, units, skills: snap.map(k => ({ id: k.id, isAlly: k.isAlly, state: k.state, secondsLeft: k.secondsLeft, phaseSeconds: k.phaseSeconds })), effects, shots, hits, summons, buffs: { ally: buffsOf(true), enemy: buffsOf(false) } };
}
/** "Meteorite 12.3k on P2" style log line for one event. */
function describeEvent(e, who, fmt) {
    const by = e.source === 'skill' ? e.skillId ?? 'Skill'
        : e.source === 'buff' ? e.skillId ?? 'Buff'
            : e.source === 'reflect' ? 'Reflect'
                : e.source === 'lifesteal' ? 'Lifesteal'
                    : e.source === 'ranged' ? 'Shot' : e.source === 'melee' ? 'Swing' : 'Hit';
    const event = e.heal ? 'Heal' : e.dodged ? 'Dodge' : e.blocked ? 'Block' : e.critical ? 'Crit' : 'Hit';
    const amount = e.dodged ? 'miss' : e.blocked ? `${fmt(e.dmg)} blocked` : fmt(e.dmg);
    return { event, details: `${by}: ${amount} ${e.heal ? 'to' : 'on'} ${who(e.targetId)}${e.reflected && !e.heal && e.source !== 'reflect' ? ' (reflected)' : ''}` };
}

},"engine/dummyRun.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TESTED_SECONDS = exports.OPENING_SECONDS = exports.WARMUP_SECONDS = void 0;
exports.steadyStateRun = steadyStateRun;
exports.testedRun = testedRun;
exports.openingRun = openingRun;
exports.engineCheck = engineCheck;
exports.pvpSkillRun = pvpSkillRun;
/**
 * Engine check: the player's real DPS/HPS measured by running the combat engine against
 * non-attacking, effectively unkillable dummies. This is the measurement the analytic figures in
 * src/utils/statEngine.ts are verified against (within 1% at steady state), plus what a formula
 * cannot give: the opening of a battle and several targets at once.
 *
 *   tested run     the "Tested DPS/HPS" of the UI: TESTED_SECONDS (24 h) of game time after the
 *                  warm-up against one dummy, averaged per second and split by source (weapon,
 *                  each buff's part of the weapon hits, each skill, regen, lifesteal, skill heals)
 *
 *   steady state   dummies stand where the player stops (2 * radius + attack range, just inside),
 *                  damage and healing are counted from WARMUP_SECONDS on, so the 4 s initial skill
 *                  charge and the first casts are out of the window
 *   opening        a main battle start: WaveRunner's 2.0 s wave delay (SetupBattle 0x77EAB50), the
 *                  dummy at player.X + 15 (the spawn distance), the player walks in; everything the
 *                  first OPENING_SECONDS deal counts
 *   N targets      the steady-state run with N dummies in the main-battle formation: area skills
 *                  hit all of them, the weapon hits one
 *
 * Healing is measured "gross": the player's HpMax is raised far above its HP, so lifesteal, regen
 * and buff heals are never clamped at full HP (regen scales on hpMaxNoMulti, which is untouched).
 */
const scene_1 = require("engine/scene.js");
const skills_1 = require("engine/skills.js");
const modes_1 = require("engine/modes.js");
/** Seconds discarded at the start of a steady-state run. */
exports.WARMUP_SECONDS = 60;
/** Length of the opening window. */
exports.OPENING_SECONDS = 60;
/**
 * Dummy HP and the player's raised HpMax. Far beyond any damage or healing a run can add up (10^18
 * capped the 24 h tested run at 10^18 / 86400 = 11.57T DPS and HPS), and still far from
 * overflowing a double when a fraction of it is taken.
 */
const HUGE = 1e100;
const UNIT_RADIUS = 0.35;
/**
 * Dummies are refilled after every tick, so no damage total can ever kill them: a dead dummy is
 * swept and stops taking hits while the run keeps counting seconds.
 */
function keepAlive(units) {
    for (const u of units) {
        u.hp = HUGE;
        u.killed = false;
    }
}
function dummySpec(x, y) {
    return {
        isAlly: false,
        pos: { x, y },
        stats: { hpMax: HUGE, hpMaxNoMulti: HUGE, dmg: 0, moveSpeed: 0 },
        hp: HUGE,
        // Never attacks: no unit is ever inside a negative range.
        attackRange: -1e9,
        windupTime: 0.5,
        attackDuration: 1.5,
        tag: 'dummy',
    };
}
function addGrossPlayer(scene, unit) {
    const player = scene.addUnit({ ...unit, pos: { x: 0, y: 0 } });
    // Gross healing: HP far below HpMax, so no heal is clamped. Buffs rewrite stats.hpMax from
    // baseHpMax every tick, so both are raised.
    player.baseHpMax = HUGE;
    player.stats.hpMax = HUGE;
    player.hp = 1;
    return player;
}
/** Damage per second on the dummies and healing per second, over [WARMUP_SECONDS, seconds]. */
function steadyStateRun(unit, skills, targets, seconds, seed) {
    const sm = new skills_1.SkillManager();
    for (const s of skills)
        sm.addSkill({ ...s, isAlly: true });
    const scene = new scene_1.CombatScene({ seed, skillSystem: (s) => sm.execute(s) });
    const player = addGrossPlayer(scene, unit);
    const distance = 2 * UNIT_RADIUS + Math.max(0, unit.attackRange) - 1e-3;
    const ids = new Set();
    const dummies = (0, modes_1.mainBattleFormation)(Math.max(1, targets)).map((f) => scene.addUnit(dummySpec(distance + f.x, f.y)));
    for (const d of dummies)
        ids.add(d.id);
    const warm = Math.round(exports.WARMUP_SECONDS * 10);
    const ticks = Math.max(warm + 10, Math.round(seconds * 10));
    let dmg = 0;
    let hp0 = 0;
    for (let t = 0; t < ticks; t++) {
        if (t === warm)
            hp0 = player.hp;
        scene.tick();
        keepAlive(dummies);
        if (t >= warm) {
            for (const e of scene.tickEvents)
                if (!e.heal && !e.dodged && ids.has(e.targetId))
                    dmg += e.dmg;
        }
        sm.tryAutoActivate(scene, true);
    }
    const window = (ticks - warm) / 10;
    return { dps: dmg / window, hps: (player.hp - hp0) / window };
}
/** Game time of the tested run: 24 hours, 864000 ticks at 10 Hz. */
exports.TESTED_SECONDS = 24 * 3600;
function sourceKey(e) {
    if (e.source === 'skill' && e.skillId)
        return `skill:${e.skillId}`;
    if (e.source === 'reflect')
        return 'reflect';
    return 'weapon';
}
/**
 * The tested DPS/HPS: one non-attacking, unkillable dummy at the player's stop distance, the
 * first WARMUP_SECONDS run and dropped, then `seconds` of game time averaged. Gross healing
 * (see addGrossPlayer). `onProgress(fraction)` is called every `progressEvery` ticks.
 */
function testedRun(unit, skills, seconds = exports.TESTED_SECONDS, seed = 1, onProgress, progressEvery = 36000) {
    const sm = new skills_1.SkillManager();
    for (const s of skills)
        sm.addSkill({ ...s, isAlly: true });
    const scene = new scene_1.CombatScene({ seed, skillSystem: (s) => sm.execute(s) });
    const player = addGrossPlayer(scene, unit);
    const distance = 2 * UNIT_RADIUS + Math.max(0, unit.attackRange) - 1e-3;
    const dummy = scene.addUnit(dummySpec(distance, 0));
    const dummyId = dummy.id;
    const warm = Math.round(exports.WARMUP_SECONDS * 10);
    const ticks = warm + Math.max(10, Math.round(seconds * 10));
    const dmg = {};
    const heal = {};
    const add = (m, k, v) => { m[k] = (m[k] ?? 0) + v; };
    let hp0 = 0;
    for (let t = 0; t < ticks; t++) {
        if (t === warm)
            hp0 = player.hp;
        scene.tick();
        keepAlive([dummy]);
        // Activations land in this tick's events too (a buff's Health grant), so count after it.
        sm.tryAutoActivate(scene, true);
        if (t >= warm) {
            // applyDmg emits a hit, then its lifesteal heal: the heal belongs to the hit before it.
            let last = 'weapon';
            for (const e of scene.tickEvents) {
                if (e.heal) {
                    if (e.targetId !== player.id)
                        continue;
                    if (e.source === 'lifesteal')
                        add(heal, `lifesteal:${last}`, e.dmg);
                    else if (e.skillId)
                        add(heal, `heal:${e.skillId}`, e.dmg);
                    continue;
                }
                if (e.dodged || e.targetId !== dummyId)
                    continue;
                last = sourceKey(e);
                let own = e.dmg;
                if (last === 'weapon' && e.buffDmg) {
                    for (const k in e.buffDmg) {
                        add(dmg, `buff:${k}`, e.buffDmg[k]);
                        own -= e.buffDmg[k];
                    }
                }
                add(dmg, last, own);
            }
        }
        if (onProgress && (t + 1) % progressEvery === 0)
            onProgress((t + 1) / ticks);
    }
    const window = (ticks - warm) / 10;
    const counted = Object.values(heal).reduce((a, b) => a + b, 0);
    const regen = player.hp - hp0 - counted;
    if (Math.abs(regen) > 0)
        heal.regen = regen;
    const perSecond = (m) => {
        const out = {};
        for (const k in m)
            out[k] = m[k] / window;
        return out;
    };
    const dpsBySource = perSecond(dmg);
    const hpsBySource = perSecond(heal);
    const sum = (m) => Object.values(m).reduce((a, b) => a + b, 0);
    return { seconds: window, seed, dps: sum(dpsBySource), hps: sum(hpsBySource), dpsBySource, hpsBySource };
}
/** Damage per second over the first OPENING_SECONDS of a main battle against one dummy. */
function openingRun(unit, skills, seed) {
    const sm = new skills_1.SkillManager();
    for (const s of skills)
        sm.addSkill({ ...s, isAlly: true });
    const scene = new scene_1.CombatScene({ seed, keepEvents: true, skillSystem: (s) => sm.execute(s) });
    const player = addGrossPlayer(scene, unit);
    const { pos: _pos, isAlly: _ally, ...dummy } = dummySpec(0, 0);
    const ticks = Math.round(exports.OPENING_SECONDS * 10);
    // Main battle defaults: spawn distance 15, 2.0 s before the first wave.
    new modes_1.WaveRunner(scene, player, [[{ ...dummy, offset: { x: 0, y: 0 } }]], { maxTicks: ticks }, sm).run();
    const ids = new Set(scene.units.filter((u) => u.tag === 'dummy').map((u) => u.id));
    let dmg = 0;
    for (const e of scene.events)
        if (!e.heal && !e.dodged && ids.has(e.targetId))
            dmg += e.dmg;
    return dmg / exports.OPENING_SECONDS;
}
function engineCheck(unit, skills, o = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const TESTED_SHARE = 0.9;
    const tested = testedRun(unit, skills, o.testedSeconds ?? exports.TESTED_SECONDS, 1, (f) => o.onProgress?.(f * TESTED_SHARE));
    const seeds = o.seeds ?? 3;
    const seconds = o.seconds ?? 360;
    const counts = o.targetCounts ?? [1, 3, 5];
    const targets = counts.map((count) => ({ count, dps: 0 }));
    let dps = 0, hps = 0, openingDps = 0;
    const steps = seeds * (counts.length + 1);
    let done = 0;
    const step = () => o.onProgress?.(TESTED_SHARE + ((1 - TESTED_SHARE) * ++done) / steps);
    for (let seed = 1; seed <= seeds; seed++) {
        for (const row of targets) {
            const r = steadyStateRun(unit, skills, row.count, seconds, seed);
            row.dps += r.dps / seeds;
            if (row.count === 1) {
                dps += r.dps / seeds;
                hps += r.hps / seeds;
            }
            step();
        }
        openingDps += openingRun(unit, skills, seed) / seeds;
        step();
    }
    if (!counts.includes(1)) {
        for (let seed = 1; seed <= seeds; seed++) {
            const r = steadyStateRun(unit, skills, 1, seconds, seed);
            dps += r.dps / seeds;
            hps += r.hps / seeds;
        }
    }
    o.onProgress?.(1);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return { tested, dps, hps, openingDps, targets, seeds, seconds, ms: t1 - t0 };
}
/**
 * A PvP battle against a dummy, for the skill cycle: setupPvp with the player's loadout on both
 * sides (the shared HP multiplier, the 18 spawn gap and the opponent walking in like a mirror
 * would), then the opponent is made unkillable, harmless and statless (no dodge, block or reflect).
 * It runs PvpMatchTimerSeconds of frames (timerFrames) in runPvp's order: tick, then the player's
 * TryActivateSkills. Every skill hit and every cast is traced, so a cast whose meteor or projectile
 * lands after the timer shows as wasted.
 */
function pvpSkillRun(loadout, skills, cfg, seed = 1) {
    const sm = new skills_1.SkillManager();
    for (const s of skills)
        sm.addSkill({ ...s, isAlly: true });
    const scene = new scene_1.CombatScene({ seed, skillSystem: (s) => sm.execute(s) });
    const dummy = {
        ...loadout,
        stats: { dmg: 0, moveSpeed: loadout.stats.moveSpeed },
        petCount: 0, skillCount: 0, hasMount: false, tag: 'dummy',
    };
    const setup = (0, modes_1.setupPvp)(loadout, dummy, cfg, scene);
    const target = setup.enemy;
    target.baseHpMax = HUGE;
    target.stats.hpMax = HUGE;
    target.hp = HUGE;
    const frames = (0, modes_1.timerFrames)(setup.timerSeconds);
    const order = sm.snapshot();
    const traces = order.map((s, i) => ({
        id: s.id, slot: skills.find(k => k.id === s.id)?.slot ?? i, casts: [], damage: 0, hits: 0,
        lastHitTick: -1, wastedCasts: 0, activeTicks: 0, firstHitDelayTicks: -1,
    }));
    const firstHit = traces.map(() => -1);
    const byId = new Map(traces.map(t => [t.id, t]));
    for (let t = 0; t < frames; t++) {
        scene.tick();
        keepAlive([target]);
        for (const e of scene.tickEvents) {
            if (e.heal || e.dodged || e.targetId !== target.id)
                continue;
            if (e.source === 'skill' && e.skillId) {
                const tr = byId.get(e.skillId);
                if (tr) {
                    tr.damage += e.dmg;
                    tr.hits++;
                    tr.lastHitTick = scene.tickCount;
                    const i = traces.indexOf(tr);
                    if (firstHit[i] < 0)
                        firstHit[i] = scene.tickCount;
                }
            }
            if (e.buffDmg)
                for (const k in e.buffDmg) {
                    const tr = byId.get(k);
                    if (tr) {
                        tr.damage += e.buffDmg[k];
                        tr.hits++;
                        tr.lastHitTick = scene.tickCount;
                    }
                }
        }
        const before = sm.snapshot();
        sm.tryAutoActivate(scene, true);
        const after = sm.snapshot();
        after.forEach((s, i) => {
            if (s.state === 'active' && before[i].state !== 'active')
                traces[i].casts.push(scene.tickCount);
            if (s.state === 'active')
                traces[i].activeTicks++;
        });
    }
    let skillDamage = 0;
    for (const [i, tr] of traces.entries()) {
        tr.wastedCasts = tr.casts.filter(c => c > tr.lastHitTick).length;
        if (firstHit[i] >= 0 && tr.casts.length > 0)
            tr.firstHitDelayTicks = firstHit[i] - tr.casts[0];
        if (!order[i].isBuff)
            skillDamage += tr.damage;
    }
    return { timerSeconds: setup.timerSeconds, frames, skills: traces, skillDamage };
}

},"utils/BattleHelper.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ageScale = ageScale;
exports.getAvailableStages = getAvailableStages;
exports.calculateEnemyHp = calculateEnemyHp;
exports.calculateEnemyDmg = calculateEnemyDmg;
exports.calculateProgressDifficultyIdx = calculateProgressDifficultyIdx;
const enemies_1 = require("engine/enemies.js");
/**
 * Read one enemy age-scaling magnitude, whichever of the two shapes the config uses.
 *
 * Up to 2026_07 the extraction wrote these as `{"Damage": {"Raw": 500}}`. From 2026_08_21, the
 * build parsed with the fixed Metaplay parser, they are plain numbers: `{"Damage": 10.0}`. Reading
 * `.Raw` off a number gives `undefined`, which reached the engine as an enemy with no health at
 * all, so every battle ran to its tick cap and the progress predictor never produced a result.
 *
 * The two forms differ by a constant factor of 50, measured across all 11 ages for both fields:
 *
 *     age 0    Raw 500        plain 10.0        ratio 50.0
 *     age 5    Raw 256000     plain 5120.0      ratio 50.0
 *     age 10   Raw 786432000  plain 15728640.0  ratio 50.0
 *
 * The engine is calibrated against the legacy magnitude, so the plain form is brought up to it
 * rather than the other way round. Anything else silently makes every enemy 50 times weaker.
 */
const AGE_SCALE_FIXED_POINT = 50;
function ageScale(value) {
    if (typeof value === 'number')
        return value * AGE_SCALE_FIXED_POINT;
    if (value && typeof value.Raw === 'number')
        return value.Raw;
    return 0;
}
// --- Helper Functions ---
function getAvailableStages(libs) {
    if (!libs.mainBattleLibrary)
        return [];
    const stages = [];
    const keys = Object.keys(libs.mainBattleLibrary);
    keys.forEach(key => {
        const ageMatch = key.match(/'AgeIdx': (\d+)/);
        const battleMatch = key.match(/'BattleIdx': (\d+)/);
        if (ageMatch && battleMatch) {
            stages.push({
                ageIdx: parseInt(ageMatch[1]),
                battleIdx: parseInt(battleMatch[1])
            });
        }
    });
    return stages.sort((a, b) => {
        if (a.ageIdx !== b.ageIdx)
            return a.ageIdx - b.ageIdx;
        return a.battleIdx - b.battleIdx;
    });
}
/**
 * Main-battle enemy HP at its real magnitude (MainBattleBalancing.GetEnemyHp, 0x7824548):
 * AgeScaling.Health x the difficulty multiplier (mainBattleDifficultyMultipliers). Kept for old imports; the
 * simulators use src/engine/enemies.ts (mainBattleWaveSpecs) directly.
 */
function calculateEnemyHp(difficultyIdx, ageScaling, mainBattleConfig, _weaponInfo, _libs) {
    return (0, enemies_1.realAgeScale)(ageScaling.Health) * (0, enemies_1.mainBattleDifficultyMultipliers)(mainBattleConfig, difficultyIdx).hp;
}
/**
 * Main-battle enemy damage (GetEnemyDmg, 0x77EA2D4): AgeScaling.Damage x DmgMulti, times
 * EnemyRangedDamageMultiplier when the weapon IsRanged.
 */
function calculateEnemyDmg(difficultyIdx, ageScaling, mainBattleConfig, weaponInfo, enemyRangedMulti, _libs) {
    const base = (0, enemies_1.realAgeScale)(ageScaling.Damage) * (0, enemies_1.mainBattleDifficultyMultipliers)(mainBattleConfig, difficultyIdx).dmg;
    return weaponInfo && weaponInfo.IsRanged ? base * enemyRangedMulti : base;
}
/**
 * @deprecated The game has no global progress index: a battle is (difficulty, age, battle) and
 * BattleIdx never scales stats. Kept only so old imports compile.
 */
function calculateProgressDifficultyIdx(ageIdx, battleIdx, difficultyMode, mainBattleLibrary) {
    let totalBattles = 0;
    for (let age = 0; age < ageIdx; age++) {
        const ageKey = `{'AgeIdx': ${age}`;
        totalBattles += Object.keys(mainBattleLibrary).filter(k => k.includes(ageKey)).length;
    }
    const battlesPerDifficulty = Object.keys(mainBattleLibrary).length;
    return totalBattles + battleIdx + difficultyMode * battlesPerDifficulty;
}

},"utils/statEngine.js":function(module,exports,require){
"use strict";
/**
 * StatEngine
 * Central engine for calculating player stats from all sources (Items, Pets, Tech Tree, Mounts, Skills).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.StatEngine = exports.DEFAULT_STATS = void 0;
exports.calculateStats = calculateStats;
const clanTechStacking_1 = require("utils/clanTechStacking.js");
const fairies_1 = require("utils/fairies.js");
const constants_1 = require("utils/constants.js");
const skills_1 = require("engine/skills.js");
const skillYield_1 = require("engine/skillYield.js");
const ascensionUtils_1 = require("utils/ascensionUtils.js");
const skinArchive_1 = require("utils/skinArchive.js");
const statAttribution_1 = require("types/statAttribution.js");
exports.DEFAULT_STATS = {
    basePlayerDamage: 10,
    basePlayerHealth: 80,
    itemDamage: 0,
    itemHealth: 0,
    weaponDamage: 0,
    petDamage: 0,
    petHealth: 0,
    skillPassiveDamage: 0,
    skillPassiveHealth: 0,
    mountDamage: 0,
    mountHealth: 0,
    attackRangeBonus: 0,
    contextBonuses: {
        mission: { dmg: 0, hp: 0 },
        clanWar: { dmg: 0, hp: 0 },
        league: { dmg: 0, hp: 0 },
        dungeon: {
            hammer: { dmg: 0, hp: 0 },
            skill: { dmg: 0, hp: 0 },
            egg: { dmg: 0, hp: 0 },
            potion: { dmg: 0, hp: 0 },
        },
    },
    totalDamage: 10,
    totalHealth: 80,
    meleeDamage: 16,
    rangedDamage: 10,
    damageMultiplier: 1,
    healthMultiplier: 1,
    secondaryDamageMulti: 0,
    secondaryHealthMulti: 0,
    mountedDamage: 0,
    mountedHealth: 0,
    skinDamageMulti: 0,
    skinHealthMulti: 0,
    setDamageMulti: 0,
    setHealthMulti: 0,
    meleeDamageMultiplier: 0,
    rangedDamageMultiplier: 0,
    attackSpeedMultiplier: 1,
    moveSpeed: 0,
    criticalChance: 0,
    criticalDamage: 1.2,
    blockChance: 0,
    reflectChance: 0,
    criticalDamageReduction: 0,
    nthAttackDamageMulti: 0,
    nthAttackInterval: 0,
    doubleDamageChance: 0,
    healthRegen: 0,
    lifeSteal: 0,
    skillDamageMultiplier: 1,
    skillHealthMultiplier: 1,
    skillCooldownReduction: 0,
    experienceMultiplier: 1,
    sellPriceMultiplier: 1,
    forgeFreebieChance: 0,
    eggFreebieChance: 0,
    mountFreebieChance: 0,
    isRangedWeapon: false,
    combatIsRanged: false,
    weaponAttackRange: 1,
    weaponWindupTime: 0.5,
    weaponAttackDuration: 1.0,
    isAiming: false,
    weaponHandOffset: { x: 0, y: 0 },
    weaponMuzzleOffset: { x: 0, y: 0 },
    hasProjectile: false,
    projectileSpeed: 0,
    projectileRadius: 0,
    projectileAffectedByGravity: false,
    skillDps: 0,
    skillBuffDps: 0,
    theoreticalSkillBuffDps: 0,
    skillBreakdown: [],
    lifestealHps: 0,
    theoreticalLifestealHps: 0,
    reflectDps: 0,
    realReflectDps: 0,
    skillHps: 0,
    theoreticalTotalHps: 0,
    realTotalHps: 0,
    weaponDps: 0,
    realWeaponDps: 0,
    realTotalDps: 0,
    realAps: 0,
    realCycleTime: 0,
    realDoubleHitCycle: 0,
    realDoubleHitAps: 0,
    doubleHitDelay: 0,
    averageTotalDps: 0,
    power: 0,
    powerDamageMultiplier: 8,
    maxItemLevels: {
        'Weapon': 99,
        'Helmet': 99,
        'Body': 99,
        'Gloves': 99,
        'Belt': 99,
        'Necklace': 99,
        'Ring': 99,
        'Shoe': 99,
    },
    damageBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    healthBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    skillDamageBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    skillHealthBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    critChanceBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    critDamageBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    doubleDamageBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    attackSpeedBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    skillCooldownBreakdown: { substats: 0, tree: 0, ascension: 0, skins: 0, sets: 0, other: 0 },
    statCounts: {},
    equipDamageMultiplier: 1,
    equipHealthMultiplier: 1,
    buffHitMetrics: [],
    hitDamage: 0,
    hitDamageCrit: 0,
    hitDamageBuffed: 0,
    hitDamageBuffedCrit: 0,
};
/** 'CriticalChanceBoost' -> 'Critical Chance Boost' (tech node types are PascalCase ids) */
const nodeTypeLabels = new Map();
function formatNodeType(nodeType) {
    if (!nodeType)
        return 'Unknown Node';
    let label = nodeTypeLabels.get(nodeType);
    if (label === undefined) {
        label = nodeType.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
        nodeTypeLabels.set(nodeType, label);
    }
    return label;
}
/**
 * Tree node by Id. The position library is immutable config, so its Id index is built once per
 * library object (a plain Nodes.find per lookup made every calculateStats quadratic in the tree).
 */
const nodeIndexes = new WeakMap();
function treeNodeById(treeData, nodeId) {
    let index = nodeIndexes.get(treeData);
    if (!index) {
        index = new Map();
        for (const n of treeData.Nodes || [])
            if (!index.has(n.Id))
                index.set(n.Id, n);
        nodeIndexes.set(treeData, index);
    }
    return index.get(nodeId);
}
class StatEngine {
    profile;
    libs;
    stats;
    nodeValidityCache = new Map();
    validNodesCache = new Map();
    // Trackers
    debugLogs = [];
    displayStats = {};
    // Tech tree modifiers stored by NODE NAME (same as Verify.tsx)
    techModifiers = {};
    // Mapping from item slot to tech tree node name
    static slotToSkinType = skinArchive_1.SLOT_TO_SKIN_TYPE;
    static slotToTechBonus = {
        'Weapon': 'WeaponBonus',
        'Helmet': 'HelmetBonus',
        'Body': 'BodyBonus',
        'Gloves': 'GloveBonus',
        'Belt': 'BeltBonus',
        'Necklace': 'NecklaceBonus',
        'Ring': 'RingBonus',
        'Shoe': 'ShoeBonus'
    };
    // Secondary stats collected separately (same as Verify.tsx)
    secondaryStats = {
        damageMulti: 0,
        healthMulti: 0,
        meleeDamageMulti: 0,
        rangedDamageMulti: 0,
        criticalChance: 0,
        criticalDamage: 0,
        doubleDamageChance: 0,
        attackSpeed: 0,
        lifeSteal: 0,
        healthRegen: 0,
        blockChance: 0,
        skillCooldownMulti: 0,
        skillDamageMulti: 0,
        skillHealthMulti: 0,
        moveSpeed: 0,
        criticalDamageReduction: 0,
        nthAttackDamageMulti: 0,
    };
    // Mount flat stats
    mountDamage = 0;
    mountHealth = 0;
    // Skin multipliers (accumulated per-item in collectItemStats)
    skinDamageMulti = 0;
    skinHealthMulti = 0;
    // Set bonuses (from SetsLibrary.json)
    setDamageMulti = 0;
    setHealthMulti = 0;
    // Forge Ascension multipliers
    forgeAscensionDamageMulti = 0;
    forgeAscensionHealthMulti = 0;
    // Item Max Level Bonuses per slot
    maxLevelBonuses = {
        'Weapon': 0,
        'Helmet': 0,
        'Body': 0,
        'Gloves': 0,
        'Belt': 0,
        'Necklace': 0,
        'Ring': 0,
        'Shoe': 0
    };
    // Attribution tracking (opt-in: off in the optimizer/sweep hot paths)
    trackAttribution;
    attribution = { byStat: {}, formula: {} };
    constructor(profile, libs, trackAttribution = false) {
        // Skins equipped from the archive are worn as the archive has them now (stats, level).
        this.profile = (0, skinArchive_1.withArchivedSkins)(profile);
        this.libs = libs;
        this.trackAttribution = trackAttribution;
        this.stats = { ...exports.DEFAULT_STATS };
    }
    calculate() {
        this.reset();
        this.loadBaseStats();
        // Phase 1: Collect Tech Tree Modifiers by NODE NAME (same as Verify.tsx)
        this.collectTechModifiers();
        // Phase 2: Collect Flat Stats (Items, Pets) with tech tree bonuses applied
        // collectItemStats also applies per-item skin multipliers
        this.collectItemStats();
        this.collectPetStats();
        // Phase 2.5: Collect Skin Set Bonuses
        this.collectSkinSetBonuses();
        // Phase 3: Collect Mount Multipliers (NOT flat stats!)
        this.collectMountStats();
        // Phase 4: Collect ALL Secondary Stats from items, pets, mount
        this.collectAllSecondaryStats();
        // Phase 5: Collect Skill Stats
        this.collectSkillStats();
        // Phase 6: Collect Tech Tree Stats (Experience, SellPrice, FreebieChance, etc.)
        this.collectTechTreeStats();
        // Phase 7: Compute Final Totals using VERIFIED formula from Verify.tsx
        this.finalizeCalculation();
        return this.stats;
    }
    getTechModifiers() {
        return this.techModifiers;
    }
    /**
     * Helper to check recursively if a node's requirements are met
     */
    checkNodeValidity(treeName, treeData, levels, nodeId, visited = new Set()) {
        const cacheKey = `${treeName}:${nodeId}`;
        // 1. Cache check: if this was already computed in this pass, return it straight away
        if (this.nodeValidityCache.has(cacheKey)) {
            return this.nodeValidityCache.get(cacheKey);
        }
        // Prevent cycles
        if (visited.has(nodeId))
            return false;
        // Check level > 0
        const level = levels[nodeId];
        if (!level || level <= 0) {
            this.nodeValidityCache.set(cacheKey, false);
            return false;
        }
        // Check requirements
        const node = treeNodeById(treeData, nodeId);
        if (!node) {
            this.nodeValidityCache.set(cacheKey, false);
            return false;
        }
        // Optimization: use the SAME Set reference for recursion logic (backtracking) 
        // instead of creating new Set(visited) every time to save garbage collection.
        visited.add(nodeId);
        let isValid = true;
        if (node.Requirements && node.Requirements.length > 0) {
            for (const reqId of node.Requirements) {
                // Recursive validity check
                if (!this.checkNodeValidity(treeName, treeData, levels, reqId, visited)) {
                    isValid = false;
                    break;
                }
            }
        }
        visited.delete(nodeId); // Backtrack
        // 2. Store the result in the cache
        this.nodeValidityCache.set(cacheKey, isValid);
        return isValid;
    }
    reset() {
        // Deep clone DEFAULT_STATS to ensure breakdowns (objects) don't accumulate across calculations
        this.stats = JSON.parse(JSON.stringify(exports.DEFAULT_STATS));
        this.displayStats = {};
        this.debugLogs = [];
        // Reset attribution separately: it holds live profile references and must never be
        // routed through the DEFAULT_STATS deep clone above.
        this.attribution = { byStat: {}, formula: {} };
        // Clear the caches on every fresh calculation
        this.nodeValidityCache.clear();
        this.validNodesCache.clear();
        // Reset secondary stats
        this.secondaryStats = {
            damageMulti: 0,
            healthMulti: 0,
            meleeDamageMulti: 0,
            rangedDamageMulti: 0,
            criticalChance: 0,
            criticalDamage: 0,
            doubleDamageChance: 0,
            attackSpeed: 0,
            lifeSteal: 0,
            healthRegen: 0,
            blockChance: 0,
            skillCooldownMulti: 0,
            skillDamageMulti: 0,
            skillHealthMulti: 0,
            moveSpeed: 0,
            criticalDamageReduction: 0,
            nthAttackDamageMulti: 0,
        };
        // Reset mount flat stats
        this.mountDamage = 0;
        this.mountHealth = 0;
        this.stats.mountedDamage = 0;
        this.stats.mountedHealth = 0;
        // Reset skin/set multipliers
        this.skinDamageMulti = 0;
        this.skinHealthMulti = 0;
        this.setDamageMulti = 0;
        this.setHealthMulti = 0;
        this.forgeAscensionDamageMulti = 0;
        this.forgeAscensionHealthMulti = 0;
        // Reset max levels
        this.maxLevelBonuses = { 'Weapon': 0, 'Helmet': 0, 'Body': 0, 'Gloves': 0, 'Belt': 0, 'Necklace': 0, 'Ring': 0, 'Shoe': 0 };
        this.stats.statCounts = {};
    }
    parseBaseStats() {
        // ItemBalancingConfig drives every base number. No guessed fallback: callers wait for the
        // config to load (useGlobalStats and friends gate on it). Without it every base number is
        // NaN (unknown), so nothing downstream can show a made-up value; the tech/clan modifier
        // maps do not depend on it and stay valid.
        const config = this.libs.itemBalancingConfig;
        if (!config) {
            return {
                baseDamage: NaN, baseHealth: NaN, baseCritDamage: NaN, meleeDamageMultiplier: NaN,
                powerDamageMultiplier: NaN, levelScalingBase: NaN, itemBaseMaxLevel: NaN,
            };
        }
        return {
            baseDamage: config.PlayerBaseDamage,
            baseHealth: config.PlayerBaseHealth,
            baseCritDamage: config.PlayerBaseCritDamage,
            meleeDamageMultiplier: config.PlayerMeleeDamageMultiplier,
            powerDamageMultiplier: config.PlayerPowerDamageMultiplier,
            levelScalingBase: config.LevelScalingBase,
            itemBaseMaxLevel: config.ItemBaseMaxLevel + 1,
        };
    }
    loadBaseStats() {
        const base = this.parseBaseStats();
        this.stats.basePlayerDamage = base.baseDamage;
        this.stats.basePlayerHealth = base.baseHealth;
        this.stats.criticalDamage = 1 + base.baseCritDamage;
        // Weapon Info
        const weapon = this.profile.items.Weapon;
        if (weapon && this.libs.weaponLibrary) {
            const baseKey = `{'Age': ${weapon.age}, 'Type': 'Weapon', 'Idx': ${weapon.idx}}`;
            const baseData = this.libs.weaponLibrary[baseKey];
            if (baseData)
                this.applyCombatWeapon(baseData, weapon.skin?.idx);
        }
    }
    /**
     * The weapon the battle runs on. Every mode passes the SKINNED weapon id to SetUnitWeapon
     * (0x77E8D10): GetSkinnedItemId (0x77FB0B0) returns, when a weapon skin is visible,
     * ItemId(-1001 if the equipped weapon IsRanged else -1000, Weapon, skin idx) (SkinConfig.
     * GetSecondaryItemId / GetMainItemId), and that row supplies AttackRange, WindupTime,
     * AttackDuration, IsRanged, IsAiming, Hand, Offset and the projectile, which exists only when
     * the row IsRanged with ProjectileId >= 0 (otherwise the hit lands at once, like melee).
     * The equipped weapon keeps deciding the melee damage multiplier (isRangedWeapon).
     */
    applyCombatWeapon(baseData, skinIdx) {
        const attackRange = baseData.AttackRange || 0;
        this.stats.isRangedWeapon = typeof baseData.IsRanged === 'boolean' ? baseData.IsRanged : attackRange >= 1; // WeaponLibrary.IsRanged
        let row = baseData;
        if (skinIdx !== undefined && this.profile.misc.useSkinWindup !== false && this.libs.weaponLibrary) {
            const skinAge = this.stats.isRangedWeapon ? -1001 : -1000;
            const skinRow = this.libs.weaponLibrary[`{'Age': ${skinAge}, 'Type': 'Weapon', 'Idx': ${skinIdx}}`];
            if (skinRow) {
                row = skinRow;
                this.debugLogs.push(`SKIN WEAPON: combat row ${skinAge}/${skinIdx} (W:${skinRow.WindupTime}s, D:${skinRow.AttackDuration}s, range ${skinRow.AttackRange})`);
            }
        }
        this.stats.combatIsRanged = typeof row.IsRanged === 'boolean' ? row.IsRanged : (row.AttackRange || 0) >= 1;
        this.stats.weaponAttackRange = row.AttackRange || 0;
        this.stats.weaponWindupTime = row.WindupTime;
        this.stats.weaponAttackDuration = row.AttackDuration;
        this.stats.isAiming = !!row.IsAiming;
        this.stats.weaponHandOffset = { x: row.Hand?.X ?? 0, y: row.Hand?.Y ?? 0 };
        this.stats.weaponMuzzleOffset = { x: row.Offset?.X ?? 0, y: row.Offset?.Y ?? 0 };
        this.stats.hasProjectile = false;
        this.stats.projectileSpeed = 0;
        this.stats.projectileRadius = 0;
        this.stats.projectileAffectedByGravity = false;
        const projId = row.ProjectileId;
        if (this.stats.combatIsRanged && projId !== undefined && projId > -1 && this.libs.projectilesLibrary) {
            const projData = this.libs.projectilesLibrary[String(projId)];
            if (projData) {
                this.stats.hasProjectile = true;
                this.stats.projectileSpeed = projData.Speed || 0;
                this.stats.projectileRadius = projData.CollisionRadius || 0;
                this.stats.projectileAffectedByGravity = !!projData.AffectedByGravity;
            }
        }
    }
    /**
     * Collect Tech Tree Modifiers by NODE NAME (same logic as Verify.tsx)
     * This stores modifiers like 'WeaponBonus', 'GloveBonus', 'PetBonusDamage', 'MountDamage', etc.
     */
    collectTechModifiers() {
        if (!this.libs.techTreeLibrary || !this.libs.techTreePositionLibrary)
            return;
        const trees = ['Forge', 'Power', 'SkillsPetTech', 'Clan'];
        for (const tree of trees) {
            const treeLevels = this.profile.techTree[tree] || {};
            if (tree === 'Clan') {
                const guildPos = this.libs.guildTechTreePositionLibrary;
                const guildUpgrade = this.libs.guildTechTreeUpgradeLibrary;
                if (!guildPos || !guildUpgrade)
                    continue;
                const clanSums = {};
                // Flatten all nodes from categories to index -> type mapping
                const nodesList = [];
                for (const cat of Object.keys(guildPos)) {
                    if (guildPos[cat]?.Nodes) {
                        nodesList.push(...guildPos[cat].Nodes);
                    }
                }
                for (const [nodeIdStr, level] of Object.entries(treeLevels)) {
                    if (typeof level !== 'number' || level <= 0)
                        continue;
                    const nodeId = parseInt(nodeIdStr);
                    const nodeType = nodesList[nodeId];
                    if (!nodeType)
                        continue;
                    const upgradeDef = guildUpgrade[nodeType];
                    if (!upgradeDef)
                        continue;
                    // ValuePerLevel is already the effective value (x2 normalised at load, see useGameData)
                    const totalVal = (0, clanTechStacking_1.clanNodeValueAtLevel)(upgradeDef, level);
                    clanSums[nodeType] = (clanSums[nodeType] || 0) + totalVal;
                }
                // Clan is the last tree, so the personal modifiers are complete here.
                (0, clanTechStacking_1.mergeClanModifiers)(this.techModifiers, clanSums, this.libs.techTreeLibrary);
                continue;
            }
            const treeData = this.libs.techTreePositionLibrary[tree];
            if (!treeData?.Nodes)
                continue;
            // Pre-calculate valid nodes
            const validNodes = new Set();
            for (const [nodeIdStr, level] of Object.entries(treeLevels)) {
                if (typeof level !== 'number' || level <= 0)
                    continue;
                const nodeId = parseInt(nodeIdStr);
                if (this.checkNodeValidity(tree, treeData, treeLevels, nodeId)) {
                    validNodes.add(nodeId);
                }
            }
            for (const nodeId of validNodes) {
                const node = treeNodeById(treeData, nodeId);
                if (!node)
                    continue;
                const nodeData = this.libs.techTreeLibrary[node.Type];
                if (!nodeData?.Stats)
                    continue;
                const level = treeLevels[nodeId];
                // Use tier-specific values if available
                const tier = node.Tier ?? 0;
                const tierStat = nodeData.StatsByTier?.[tier]?.[0];
                const baseVal = tierStat?.Value ?? nodeData.Stats[0]?.Value ?? 0;
                const increment = tierStat?.ValueIncrease ?? nodeData.Stats[0]?.ValueIncrease ?? 0;
                // Calculate total value: base + (level-1) * increment
                const totalVal = baseVal + (Math.max(0, level - 1) * increment);
                // Store by node TYPE NAME (e.g., 'WeaponBonus', 'GloveBonus', 'PetBonusDamage')
                const key = node.Type;
                this.techModifiers[key] = (this.techModifiers[key] || 0) + totalVal;
                if (key === 'SkillDamage') {
                }
            }
        }
        // Apply Forge Ascension
        const forgeAscensionLevel = this.profile.misc.forgeAscensionLevel || 0;
        if (forgeAscensionLevel > 0 && this.libs.ascensionConfigsLibrary?.Forge?.AscensionConfigPerLevel) {
            const ascConfigs = this.libs.ascensionConfigsLibrary.Forge.AscensionConfigPerLevel;
            const config = ascConfigs[Math.min(forgeAscensionLevel - 1, ascConfigs.length - 1)];
            if (config) {
                const stats = config.StatContributions || [];
                for (const stat of stats) {
                    const statType = stat.StatNode?.UniqueStat?.StatType;
                    const value = stat.Value + 1;
                    if (statType === 'Damage' || statType === 'AscensionDamage')
                        this.forgeAscensionDamageMulti = value;
                    if (statType === 'Health' || statType === 'AscensionHealth')
                        this.forgeAscensionHealthMulti = value;
                }
            }
            this.debugLogs.push(`Forge Ascension L${forgeAscensionLevel}: Damage=x${this.forgeAscensionDamageMulti.toFixed(1)}, Health=x${this.forgeAscensionHealthMulti.toFixed(1)}`);
        }
        this.debugLogs.push(`Tech Modifiers: ${JSON.stringify(this.techModifiers)}`);
    }
    getItemTypeKey(slot) {
        if (slot === 'Body')
            return 'Armour';
        if (slot === 'Shoe')
            return 'Shoes';
        return slot;
    }
    /**
     * Collect Item Stats using VERIFIED logic from Verify.tsx
     * - Uses tech tree modifiers by NODE NAME
     * - Separates weapon damage from other items
     */
    collectItemStats() {
        if (!this.libs.itemBalancingLibrary || !this.libs.itemBalancingConfig) {
            return;
        }
        const baseStats = this.parseBaseStats();
        const slots = ['Weapon', 'Helmet', 'Body', 'Gloves', 'Belt', 'Necklace', 'Ring', 'Shoe'];
        for (const slotKey of slots) {
            const item = this.profile.items[slotKey];
            if (!item)
                continue;
            const jsonType = this.getItemTypeKey(slotKey);
            const key = `{'Age': ${item.age}, 'Type': '${jsonType}', 'Idx': ${item.idx}}`;
            const itemData = this.libs.itemBalancingLibrary[key];
            if (!itemData?.EquipmentStats) {
                console.warn(`Item ${slotKey} not found: ${key}`);
                this.debugLogs.push(`Item ${slotKey} not found: ${key}`);
                continue;
            }
            let dmg = 0, hp = 0;
            for (const equipStat of itemData.EquipmentStats) {
                const statType = equipStat.StatNode?.UniqueStat?.StatType;
                let value = equipStat.Value || 0;
                // Apply level scaling: 1.01^(level-1)
                const levelExponent = Math.max(0, item.level - 1);
                value = value * Math.pow(baseStats.levelScalingBase, levelExponent);
                // Apply tech tree bonus BY NODE NAME (same as Verify.tsx)
                const bonusKey = StatEngine.slotToTechBonus[slotKey];
                const bonus = this.techModifiers[bonusKey] || 0;
                value = value * (1 + bonus);
                if (statType === 'Damage')
                    dmg += value;
                if (statType === 'Health')
                    hp += value;
            }
            // Collect Skin Multipliers (global player-level, NOT per-item)
            // StatTarget is PlayerSkinMultiplierStatTarget => applied to total player damage/health
            // The skin's stats at its level: rolled + increase * Level
            // (GetResolvedStatContributionsForLevel 0x77B5FF4, see skinArchive.resolvedSkinStats).
            if (item.skin && item.skin.stats) {
                const resolved = (0, skinArchive_1.resolvedSkinStats)(item.skin, this.libs.skinUpgradeLibrary, StatEngine.slotToSkinType[slotKey]);
                const skinDmgBonus = resolved['Damage'] || 0;
                const skinHpBonus = resolved['Health'] || 0;
                this.skinDamageMulti += skinDmgBonus;
                this.skinHealthMulti += skinHpBonus;
                this.debugLogs.push(`SKIN ${slotKey}: idx=${item.skin.idx} level=${item.skin.level || 0} Damage=+${(skinDmgBonus * 100).toFixed(1)}% Health=+${(skinHpBonus * 100).toFixed(1)}%`);
            }
            // Accumulate totals
            this.stats.itemDamage += dmg;
            this.stats.itemHealth += hp;
            // Attribution: retain the per-slot flat contribution that the accumulators above discard.
            // Recorded PRE-melee (the weapon x1.6 is surfaced as its own layer in finalizeCalculation).
            if (dmg !== 0) {
                this.track(statAttribution_1.TOTAL_DAMAGE_KEY, {
                    kind: 'item', id: `item:${slotKey}`, label: slotKey, value: dmg, op: 'add',
                    ref: { kind: 'item', slot: slotKey, item }
                });
            }
            if (hp !== 0) {
                this.track(statAttribution_1.TOTAL_HEALTH_KEY, {
                    kind: 'item', id: `item:${slotKey}`, label: slotKey, value: hp, op: 'add',
                    ref: { kind: 'item', slot: slotKey, item }
                });
            }
            // Separate weapon damage (gets base melee multiplier later)
            if (slotKey === 'Weapon') {
                this.stats.weaponDamage = dmg;
                // Check if weapon is ranged using AttackRange
                // Melee or ranged: WeaponLibrary.IsRanged
                const weaponKey = `{'Age': ${item.age}, 'Type': 'Weapon', 'Idx': ${item.idx}}`;
                const weaponData = this.libs.weaponLibrary?.[weaponKey];
                if (weaponData)
                    this.applyCombatWeapon(weaponData, item.skin?.idx);
            }
            const techBonusKey = StatEngine.slotToTechBonus[slotKey];
            this.debugLogs.push(`Item ${slotKey}: Damage=${dmg.toFixed(0)}, Health=${hp.toFixed(0)} (bonus: ${techBonusKey}=${((this.techModifiers[techBonusKey] || 0) * 100).toFixed(1)}%)`);
        }
    }
    /**
     * Collect Skin Set Bonuses from SetsLibrary.json
     * Counts equipped set pieces across all items and applies active set tier bonuses.
     * Set bonuses are Multiplier type (e.g. +10% Damage, +10% Health).
     */
    collectSkinSetBonuses() {
        // Equipped skins only, every reached tier adds, never level-scaled: skinArchive.activeSetTiers.
        for (const tier of (0, skinArchive_1.activeSetTiers)(this.profile.items, this.libs.skinsLibrary, this.libs.setsLibrary)) {
            this.setDamageMulti += tier.stats['Damage'] || 0;
            this.setHealthMulti += tier.stats['Health'] || 0;
            this.debugLogs.push(`Set ${tier.setId}: ${tier.pieces} pieces (tier ${tier.requiredPieces}), SetDamage +${(this.setDamageMulti * 100).toFixed(0)}%, SetHealth +${(this.setHealthMulti * 100).toFixed(0)}%`);
        }
    }
    /**
     * Collect Pet Stats using VERIFIED logic from Verify.tsx
     * - Uses tech tree modifiers: PetBonusDamage, PetBonusHealth
     * - Pet level is 1-indexed in profile, but LevelInfo uses 0-indexed Level property
     */
    collectPetStats() {
        if (!this.libs.petLibrary)
            return;
        const petDamageBonus = this.techModifiers['PetBonusDamage'] || 0;
        const petHealthBonus = this.techModifiers['PetBonusHealth'] || 0;
        for (let petIndex = 0; petIndex < this.profile.pets.active.length; petIndex++) {
            const pet = this.profile.pets.active[petIndex];
            const upgradeData = this.libs.petUpgradeLibrary?.[pet.rarity];
            if (!upgradeData?.LevelInfo)
                continue;
            // Pet level in profile is 1-indexed, JSON Level is 0-indexed
            const levelIdx = Math.max(0, pet.level - 1);
            const levelInfo = upgradeData.LevelInfo.find((l) => l.Level === levelIdx) || upgradeData.LevelInfo[0];
            if (!levelInfo?.PetStats?.Stats)
                continue;
            const petKey = `{'Rarity': '${pet.rarity}', 'Id': ${pet.id}}`;
            const petData = this.libs.petLibrary[petKey];
            const petType = petData?.Type || 'Balanced';
            const typeMulti = this.libs.petBalancingLibrary?.[petType] || { DamageMultiplier: 1, HealthMultiplier: 1 };
            let ascensionDmgMulti = 1;
            let ascensionHpMulti = 1;
            const petAscensionLevel = this.profile.misc.petAscensionLevel || 0;
            if (petAscensionLevel > 0 && this.libs.ascensionConfigsLibrary?.Pets?.AscensionConfigPerLevel) {
                const ascConfigs = this.libs.ascensionConfigsLibrary.Pets.AscensionConfigPerLevel;
                const config = ascConfigs[Math.min(petAscensionLevel - 1, ascConfigs.length - 1)];
                if (config) {
                    const stats = config.StatContributions || [];
                    for (const s of stats) {
                        const sType = s.StatNode?.UniqueStat?.StatType;
                        const sVal = s.Value + 1;
                        if (sType === 'Damage' || sType === 'AscensionDamage')
                            ascensionDmgMulti = sVal;
                        if (sType === 'Health' || sType === 'AscensionHealth')
                            ascensionHpMulti = sVal;
                    }
                }
            }
            let dmg = 0, hp = 0;
            for (const stat of levelInfo.PetStats.Stats) {
                const statType = stat.StatNode?.UniqueStat?.StatType;
                let value = stat.Value || 0;
                if (statType === 'Damage') {
                    value *= typeMulti.DamageMultiplier;
                    value *= (1 + petDamageBonus) * ascensionDmgMulti;
                    dmg += value;
                }
                if (statType === 'Health') {
                    value *= typeMulti.HealthMultiplier;
                    value *= (1 + petHealthBonus) * ascensionHpMulti;
                    hp += value;
                }
            }
            this.stats.petDamage += dmg;
            this.stats.petHealth += hp;
            // Attribution: dmg/hp already include tech bonus and pet ascension, so the card
            // shows the pet's true contribution and no ascension line must be re-added on top.
            const petRef = { kind: 'pet', index: petIndex, pet };
            const petLabel = pet.customName || `${pet.rarity} Pet`;
            if (dmg !== 0) {
                this.track(statAttribution_1.TOTAL_DAMAGE_KEY, { kind: 'pet', id: `pet:${petIndex}`, label: petLabel, value: dmg, op: 'add', ref: petRef });
            }
            if (hp !== 0) {
                this.track(statAttribution_1.TOTAL_HEALTH_KEY, { kind: 'pet', id: `pet:${petIndex}`, label: petLabel, value: hp, op: 'add', ref: petRef });
            }
            this.debugLogs.push(`Pet ${pet.rarity} ${pet.id} (${petType}) L${pet.level} Asc${petAscensionLevel}: Damage=${dmg.toFixed(0)}, Health=${hp.toFixed(0)}`);
        }
    }
    /**
     * Collect Mount MULTIPLIERS (NOT flat stats!) using VERIFIED logic from Verify.tsx
     * Mount gives % damage/health multipliers, not flat values
     */
    collectMountStats() {
        if (!this.profile.mount.active || !this.libs.mountUpgradeLibrary)
            return;
        const mount = this.profile.mount.active;
        const upgradeData = this.libs.mountUpgradeLibrary[mount.rarity];
        if (!upgradeData?.LevelInfo)
            return;
        // Mount level in profile is 1-indexed, JSON Level is 0-indexed
        const levelIdx = Math.max(0, mount.level - 1);
        const levelInfo = upgradeData.LevelInfo.find((l) => l.Level === levelIdx) || upgradeData.LevelInfo[0];
        if (levelInfo?.MountStats?.Stats) {
            for (const stat of levelInfo.MountStats.Stats) {
                const statType = stat.StatNode?.UniqueStat?.StatType;
                const value = stat.Value || 0;
                // Mount stats are FLAT absolute values
                if (statType === 'Damage')
                    this.mountDamage += value;
                if (statType === 'Health')
                    this.mountHealth += value;
            }
        }
        // Apply tech tree bonuses MULTIPLICATIVELY (same as Verify.tsx)
        const mountDmgMulti = this.techModifiers['MountDamage'] || 0;
        const mountHpMulti = this.techModifiers['MountHealth'] || 0;
        let ascensionDmgMulti = 0;
        let ascensionHpMulti = 0;
        const mountAscensionLevel = this.profile.misc.mountAscensionLevel || 0;
        if (mountAscensionLevel > 0 && this.libs.ascensionConfigsLibrary?.Mounts?.AscensionConfigPerLevel) {
            const ascConfigs = this.libs.ascensionConfigsLibrary.Mounts.AscensionConfigPerLevel;
            const config = ascConfigs[Math.min(mountAscensionLevel - 1, ascConfigs.length - 1)];
            if (config) {
                const stats = config.StatContributions || [];
                for (const s of stats) {
                    const sType = s.StatNode?.UniqueStat?.StatType;
                    const sVal = s.Value + 1;
                    if (sType === 'Damage' || sType === 'AscensionDamage')
                        ascensionDmgMulti = sVal;
                    if (sType === 'Health' || sType === 'AscensionHealth')
                        ascensionHpMulti = sVal;
                }
            }
        }
        this.debugLogs.push(`Mount base absolute: Damage=${this.mountDamage.toFixed(0)}, Health=${this.mountHealth.toFixed(0)}`);
        // Ascension multipliers are applied MULTIPLICATIVELY on top of tech bonuses
        this.mountDamage *= (1 + mountDmgMulti) * (ascensionDmgMulti || 1);
        this.mountHealth *= (1 + mountHpMulti) * (ascensionHpMulti || 1);
        this.debugLogs.push(`Mount final absolute: Damage=${this.mountDamage.toFixed(0)}, Health=${this.mountHealth.toFixed(0)}`);
        // Attribution: recorded after tech + ascension are folded in, so the card shows the
        // mount's true contribution. (mount is in scope from the early-return guard above.)
        const mountRef = { kind: 'mount', mount };
        const mountLabel = mount.customName || `${mount.rarity} Mount`;
        if (this.mountDamage !== 0) {
            this.track(statAttribution_1.TOTAL_DAMAGE_KEY, { kind: 'mount', id: 'mount', label: mountLabel, value: this.mountDamage, op: 'add', ref: mountRef });
        }
        if (this.mountHealth !== 0) {
            this.track(statAttribution_1.TOTAL_HEALTH_KEY, { kind: 'mount', id: 'mount', label: mountLabel, value: this.mountHealth, op: 'add', ref: mountRef });
        }
    }
    incrementStatCount(statId) {
        this.stats.statCounts[statId] = (this.stats.statCounts[statId] || 0) + 1;
    }
    /**
     * Record a per-source contribution to a stat.
     * No-op unless attribution tracking is enabled, so hot paths pay only a boolean check.
     *
     * IMPORTANT: always pass the exact value the engine consumed - never a re-derived number,
     * or the modal totals will drift from the displayed totals.
     */
    track(statKey, c) {
        if (!this.trackAttribution)
            return;
        const key = (0, statAttribution_1.canonicalStatKey)(statKey);
        (this.attribution.byStat[key] ||= []).push(c);
    }
    trackFormula(statKey, formula) {
        if (!this.trackAttribution)
            return;
        (this.attribution.formula ||= {})[statKey] = formula;
    }
    /**
     * Collect ALL Secondary Stats from items, pets, mount (same as Verify.tsx)
     * These are stored separately and applied in finalizeCalculation
     */
    collectAllSecondaryStats() {
        const collectSecondary = (statId, rawValue, ref) => {
            if (rawValue > 0) {
                this.incrementStatCount(statId);
            }
            // Game displays values rounded to 2 decimals (e.g., 11.2%), so we match that precision
            // Round to 4 decimals to allow finer precision (e.g. 4.49%)
            const rounded = Math.round(rawValue * 10000) / 10000;
            // Standardized Parsing: ALL secondary stats from items/pets are stored as Percentage Points (e.g. 10.5 = 10.5%).
            // Use strict division by 100.
            const val = rounded / 100;
            // Attribution: one call covers every case below, with the exact normalized value.
            if (ref && val !== 0) {
                const id = ref.kind === 'item' ? `item:${ref.slot}`
                    : ref.kind === 'pet' ? `pet:${ref.index}`
                        : 'mount';
                const label = ref.kind === 'item' ? ref.slot
                    : ref.kind === 'pet' ? (ref.pet.customName || `Pet ${ref.index + 1}`)
                        : (ref.mount.customName || 'Mount');
                this.track(statId, { kind: ref.kind, id, label, value: val, op: 'add', ref });
            }
            switch (statId) {
                case 'DamageMulti':
                    this.secondaryStats.damageMulti += val;
                    break;
                case 'HealthMulti':
                    this.secondaryStats.healthMulti += val;
                    break;
                case 'MeleeDamageMulti':
                    this.secondaryStats.meleeDamageMulti += val;
                    break;
                case 'RangedDamageMulti':
                    this.secondaryStats.rangedDamageMulti += val;
                    break;
                case 'CriticalChance':
                    this.secondaryStats.criticalChance += val;
                    this.stats.critChanceBreakdown.substats += val;
                    break;
                case 'CriticalMulti':
                case 'CriticalDamage':
                    this.secondaryStats.criticalDamage += val;
                    this.stats.critDamageBreakdown.substats += val;
                    break;
                case 'DoubleDamageChance':
                    this.secondaryStats.doubleDamageChance += val;
                    this.stats.doubleDamageBreakdown.substats += val;
                    break;
                case 'AttackSpeed':
                    this.secondaryStats.attackSpeed += val;
                    this.stats.attackSpeedBreakdown.substats += val;
                    break;
                case 'LifeSteal':
                    this.secondaryStats.lifeSteal += val;
                    break;
                case 'HealthRegen':
                    this.secondaryStats.healthRegen += val;
                    break;
                case 'BlockChance':
                    this.secondaryStats.blockChance += val;
                    break;
                case 'SkillCooldownMulti':
                case 'TimerSpeed':
                    this.secondaryStats.skillCooldownMulti += val;
                    this.stats.skillCooldownBreakdown.substats += val;
                    break;
                case 'SkillDamageMulti':
                    this.secondaryStats.skillDamageMulti += val;
                    break;
                case 'SkillHealthMulti':
                    this.secondaryStats.skillHealthMulti += val;
                    break;
                case 'MoveSpeed':
                    this.secondaryStats.moveSpeed += val;
                    break;
                case 'CriticalDamageReduction':
                    this.secondaryStats.criticalDamageReduction += val;
                    break;
                case 'NthAttackDamageMulti':
                    this.secondaryStats.nthAttackDamageMulti += val;
                    break;
            }
        };
        // From all items
        const slots = ['Weapon', 'Helmet', 'Body', 'Gloves', 'Belt', 'Necklace', 'Ring', 'Shoe'];
        for (const slot of slots) {
            const item = this.profile.items[slot];
            if (item?.secondaryStats) {
                for (const sec of item.secondaryStats) {
                    collectSecondary(sec.statId, sec.value, { kind: 'item', slot, item });
                }
            }
        }
        // From all pets
        for (let petIndex = 0; petIndex < this.profile.pets.active.length; petIndex++) {
            const pet = this.profile.pets.active[petIndex];
            if (pet.secondaryStats) {
                for (const sec of pet.secondaryStats) {
                    collectSecondary(sec.statId, sec.value, { kind: 'pet', index: petIndex, pet });
                }
            }
        }
        // From mount
        // MOUNT STATS FIX: User reports they are divided too many times.
        // Profile data for Mounts seems to be 0-1 scale (e.g. 0.253), unlike Items/Pets (25.3).
        // So we skip the /100 division for Mounts by passing raw value * 100 to collectSecondary 
        // (which then divides by 100), OR we just modify collectSecondary?
        // Let's modify the loop to manually add them or create a variant.
        // Easier: Just multiply by 100 here so collectSecondary's division neutralizes it.
        const activeMount = this.profile.mount.active;
        if (activeMount?.secondaryStats) {
            for (const sec of activeMount.secondaryStats) {
                // REGRESSION HANDLING: Old profiles store Mount stats as fractions (e.g. 0.013).
                // New profiles store them as percentage points (e.g. 1.3).
                // If value < 0.5, we assume it's an old fractional value and normalize it to percentage points.
                const val = sec.value < 0.5 ? sec.value * 100 : sec.value;
                collectSecondary(sec.statId, val, { kind: 'mount', mount: activeMount });
            }
        }
        this.debugLogs.push(`Secondary Stats: DamageMulti=${(this.secondaryStats.damageMulti * 100).toFixed(1)}%, HealthMulti=${(this.secondaryStats.healthMulti * 100).toFixed(1)}%, MeleeDamageMulti=${(this.secondaryStats.meleeDamageMulti * 100).toFixed(1)}%`);
    }
    collectSkillStats() {
        // Collect passives FROM all owned skills (not just equipped)
        if (!this.libs.skillPassiveLibrary || !this.libs.skillLibrary)
            return;
        // Tech tree bonuses for skill passives
        const skillPassiveDamageBonus = this.techModifiers['SkillPassiveDamage'] || 0;
        const skillPassiveHealthBonus = this.techModifiers['SkillPassiveHealth'] || 0;
        const skillActiveDamageBonus = this.techModifiers['SkillDamage'] || 0;
        const skillActiveHealthBonus = this.techModifiers['SkillDamage'] || 0;
        const passives = this.profile.skills?.passives || {};
        let totalPassiveDmg = 0;
        let totalPassiveHp = 0;
        // Global Skill Ascension bonuses
        const skillAscLevel = this.profile.misc.skillAscensionLevel || 0;
        let ascensionPassiveDmgMulti = 1;
        let ascensionPassiveHpMulti = 1;
        let ascensionActiveDmgMulti = 1;
        let ascensionActiveHpMulti = 1;
        if (skillAscLevel > 0 && this.libs.ascensionConfigsLibrary?.Skills?.AscensionConfigPerLevel) {
            const ascConfigs = this.libs.ascensionConfigsLibrary.Skills.AscensionConfigPerLevel;
            const config = ascConfigs[Math.min(skillAscLevel - 1, ascConfigs.length - 1)];
            if (config) {
                const stats = config.StatContributions || [];
                for (const s of stats) {
                    const targetInfo = (0, ascensionUtils_1.getNormalizedTarget)(s.StatNode);
                    const sTarget = targetInfo.$type;
                    const sType = s.StatNode?.UniqueStat?.StatType;
                    if (sTarget === 'ActiveSkillStatTarget') {
                        if (sType === 'Damage' || sType === 'AscensionDamage') {
                            // If it's a direct multiplier (e.g. 1.5), we use it. If it's cumulative, we add.
                            // Standard game logic: Ascension nodes usually set the multiplier or add to it.
                            ascensionActiveDmgMulti = Math.max(ascensionActiveDmgMulti, s.Value + 1);
                        }
                        if (sType === 'Health' || sType === 'AscensionHealth') {
                            ascensionActiveHpMulti = Math.max(ascensionActiveHpMulti, s.Value + 1);
                        }
                    }
                    if (sTarget === 'PassiveSkillStatTarget') {
                        if (sType === 'Damage' || sType === 'AscensionDamage') {
                            ascensionPassiveDmgMulti = Math.max(ascensionPassiveDmgMulti, s.Value + 1);
                        }
                        if (sType === 'Health' || sType === 'AscensionHealth') {
                            ascensionPassiveHpMulti = Math.max(ascensionPassiveHpMulti, s.Value + 1);
                        }
                    }
                }
            }
        }
        // Set active skill multipliers (BONUS ONLY from Tech Tree)
        // Items (substats) will be added in finalizeCalculation
        this.stats.skillDamageMultiplier = skillActiveDamageBonus;
        this.stats.skillHealthMultiplier = skillActiveHealthBonus;
        // Breakdowns for UI
        this.stats.skillDamageBreakdown.ascension = ascensionActiveDmgMulti;
        this.stats.skillDamageBreakdown.tree = skillActiveDamageBonus;
        this.stats.skillHealthBreakdown.ascension = ascensionActiveHpMulti;
        this.stats.skillHealthBreakdown.tree = skillActiveHealthBonus;
        for (const [skillId, level] of Object.entries(passives)) {
            if (typeof level !== 'number' || level <= 0)
                continue;
            const skillData = this.libs.skillLibrary[skillId];
            if (!skillData)
                continue;
            const rarity = skillData.Rarity || 'Common';
            const passiveData = this.libs.skillPassiveLibrary[rarity];
            if (!passiveData?.LevelStats)
                continue;
            // LevelStats[Level] with the stored 0-based level; out of range contributes nothing
            // (GetResolvedPassiveSkillStats, 0x77AD528), so no clamp to the last row.
            const levelInfo = passiveData.LevelStats[level - 1];
            if (!levelInfo?.Stats)
                continue;
            let skillBaseDmg = 0;
            let skillBaseHp = 0;
            for (const stat of levelInfo.Stats) {
                const statType = stat.StatNode?.UniqueStat?.StatType;
                const baseValue = stat.Value || 0;
                if (statType === 'Damage')
                    skillBaseDmg += baseValue;
                if (statType === 'Health')
                    skillBaseHp += baseValue;
            }
            // Apply tech tree bonus, ascension, and ROUND to integer for EACH skill (as the game does)
            const withBonusDmg = skillBaseDmg * (1 + skillPassiveDamageBonus) * ascensionPassiveDmgMulti;
            totalPassiveDmg += withBonusDmg; // the game keeps FD6 precision, no rounding
            const withBonusHp = skillBaseHp * (1 + skillPassiveHealthBonus) * ascensionPassiveHpMulti;
            totalPassiveHp += withBonusHp;
        }
        this.stats.skillPassiveDamage = totalPassiveDmg;
        this.stats.skillPassiveHealth = totalPassiveHp;
        this.debugLogs.push(`Skill Passives: Damage=${this.stats.skillPassiveDamage.toFixed(0)} (base: ${totalPassiveDmg.toFixed(0)}, +${(skillPassiveDamageBonus * 100).toFixed(0)}%), Health=${this.stats.skillPassiveHealth.toFixed(0)} (base: ${totalPassiveHp.toFixed(0)}, +${(skillPassiveHealthBonus * 100).toFixed(0)}%)`);
    }
    collectTechTreeStats() {
        if (!this.libs.techTreeLibrary || !this.libs.techTreePositionLibrary)
            return;
        // Iterate again but SKIP Modifier types we already handled in `collectGlobalModifiers`
        // Modifier Types: WeaponStatTarget, EquipmentStatTarget, PetStatTarget, MountStatTarget.
        const trees = ['Forge', 'Power', 'SkillsPetTech', 'Clan'];
        for (const tree of trees) {
            const treeLevels = this.profile.techTree[tree] || {};
            if (tree === 'Clan') {
                const guildPos = this.libs.guildTechTreePositionLibrary;
                const guildUpgrade = this.libs.guildTechTreeUpgradeLibrary;
                if (!guildPos || !guildUpgrade)
                    continue;
                // Flatten all nodes from categories to index -> type mapping
                const nodesList = [];
                for (const cat of Object.keys(guildPos)) {
                    if (guildPos[cat]?.Nodes) {
                        nodesList.push(...guildPos[cat].Nodes);
                    }
                }
                for (const [nodeIdStr, level] of Object.entries(treeLevels)) {
                    if (typeof level !== 'number' || level <= 0)
                        continue;
                    const nodeId = parseInt(nodeIdStr);
                    const nodeType = nodesList[nodeId];
                    if (!nodeType)
                        continue;
                    const upgradeDef = guildUpgrade[nodeType];
                    if (!upgradeDef)
                        continue;
                    const nodeData = this.libs.techTreeLibrary[nodeType];
                    if (!nodeData?.Stats)
                        continue;
                    // ValuePerLevel is already the effective value (x2 normalised at load, see useGameData)
                    const totalValue = (0, clanTechStacking_1.clanNodeValueAtLevel)(upgradeDef, level);
                    for (const stat of nodeData.Stats) {
                        if (stat.StatNode?.Condition && stat.StatNode.Condition !== 'None') {
                            continue;
                        }
                        const targetInfo = (0, ascensionUtils_1.getNormalizedTarget)(stat.StatNode);
                        const targetType = targetInfo.$type;
                        const statType = stat.StatNode?.UniqueStat?.StatType;
                        const isHandledByModifiers = (statType === 'Damage' || statType === 'Health') &&
                            (targetType === 'WeaponStatTarget' ||
                                targetType === 'EquipmentStatTarget' ||
                                targetType === 'PetStatTarget' ||
                                targetType === 'MountStatTarget' ||
                                targetType === 'ActiveSkillStatTarget' ||
                                targetType === 'PassiveSkillStatTarget');
                        if (isHandledByModifiers) {
                            continue;
                        }
                        this.applyStat({
                            statType: statType,
                            statNature: stat.StatNode?.UniqueStat?.StatNature || 'Multiplier',
                            value: totalValue,
                            target: targetType,
                            itemType: targetInfo.ItemType,
                            source: {
                                id: `tech:Clan:${nodeId}`,
                                label: `Clan Tree - ${formatNodeType(nodeType)}`,
                                detail: `Level ${level}`
                            }
                        });
                    }
                }
                continue;
            }
            const treeData = this.libs.techTreePositionLibrary[tree];
            if (!treeData?.Nodes)
                continue;
            // Pre-calculate valid nodes
            const validNodes = new Set();
            for (const [nodeIdStr, level] of Object.entries(treeLevels)) {
                if (typeof level !== 'number' || level <= 0)
                    continue;
                const nodeId = parseInt(nodeIdStr);
                if (this.checkNodeValidity(tree, treeData, treeLevels, nodeId)) {
                    validNodes.add(nodeId);
                }
            }
            for (const nodeId of validNodes) {
                const node = treeNodeById(treeData, nodeId);
                if (!node)
                    continue;
                const nodeData = this.libs.techTreeLibrary[node.Type];
                if (!nodeData?.Stats)
                    continue;
                const tier = node.Tier ?? 0;
                const tierStatsArray = nodeData.StatsByTier?.[tier];
                for (let si = 0; si < nodeData.Stats.length; si++) {
                    const stat = nodeData.Stats[si];
                    if (stat.StatNode?.Condition && stat.StatNode.Condition !== 'None') {
                        continue;
                    }
                    const targetInfo = (0, ascensionUtils_1.getNormalizedTarget)(stat.StatNode);
                    const targetType = targetInfo.$type;
                    const statType = stat.StatNode?.UniqueStat?.StatType;
                    // Skip Damage/Health stats for specific equipment/pet/mount targets 
                    // (these are handled via collectTechModifiers for bonus multipliers)
                    const isHandledByModifiers = (statType === 'Damage' || statType === 'Health') &&
                        (targetType === 'WeaponStatTarget' ||
                            targetType === 'EquipmentStatTarget' ||
                            targetType === 'PetStatTarget' ||
                            targetType === 'MountStatTarget' ||
                            targetType === 'ActiveSkillStatTarget' ||
                            targetType === 'PassiveSkillStatTarget');
                    if (isHandledByModifiers) {
                        continue;
                    }
                    const level = treeLevels[nodeId];
                    const tierStat = tierStatsArray?.[si];
                    const baseValue = tierStat?.Value ?? stat.Value ?? 0;
                    const increase = tierStat?.ValueIncrease ?? stat.ValueIncrease ?? 0;
                    const levelFactor = Math.max(0, level - 1);
                    const totalValue = baseValue + (levelFactor * increase);
                    this.applyStat({
                        statType: statType,
                        statNature: stat.StatNode?.UniqueStat?.StatNature || 'Multiplier',
                        value: totalValue,
                        target: targetType,
                        itemType: targetInfo.ItemType,
                        source: {
                            id: `tech:${tree}:${nodeId}`,
                            label: `${tree} Tree - ${formatNodeType(node.Type)}`,
                            detail: `Level ${level}`
                        }
                    });
                }
            }
        }
    }
    applyStat(stat) {
        const { statType, statNature, value, target, source } = stat;
        // Attribution helper: record under the key the value ACTUALLY lands on, so the
        // per-case branches below stay reconcilable against the *Breakdown fields.
        const attribute = (statKey) => {
            if (source && value !== 0) {
                this.track(statKey, {
                    kind: 'tech', id: source.id, label: source.label,
                    value, op: 'add', detail: source.detail
                });
            }
        };
        // Count sources
        let countKey = statType;
        if (statType === 'Damage' && statNature !== 'Additive' && !target?.includes('StatTarget'))
            countKey = 'DamageMulti';
        if (statType === 'Health' && statNature !== 'Additive' && !target?.includes('StatTarget'))
            countKey = 'HealthMulti';
        if (statType === 'CriticalDamage')
            countKey = 'CriticalMulti';
        // Check significant value
        if (Math.abs(value) > 0.0001) {
            this.incrementStatCount(countKey);
        }
        // Log interesting stats (Damage, Health)
        if (statType === 'Damage' || statType === 'Health' || statType.includes('Damage') || statType.includes('Health')) {
            this.debugLogs.push(`APPLY: ${statType} (${statNature}) Val: ${value.toFixed(4)} Tgt: ${target || 'None'}`);
        }
        switch (statType) {
            case 'Damage':
                if (statNature === 'Additive') {
                    // Normally handled in item/pet as flat. If Tech Tree gives 'Additive' damage it might be strange?
                    // Tech Tree usually 'Multiplier'.
                }
                else if (target === 'PlayerMeleeOnlyStatTarget') {
                    this.stats.meleeDamageMultiplier = this.combine(this.stats.meleeDamageMultiplier, value, statNature);
                    attribute('MeleeDamageMulti');
                }
                else if (target === 'PlayerRangedOnlyStatTarget') {
                    this.stats.rangedDamageMultiplier = this.combine(this.stats.rangedDamageMultiplier, value, statNature);
                    attribute('RangedDamageMulti');
                }
                else if (target === 'ActiveSkillStatTarget') {
                    // Skill Damage Multiplier
                    this.stats.skillDamageMultiplier = this.combine(this.stats.skillDamageMultiplier, value, statNature);
                    attribute('SkillDamageMulti');
                }
                else {
                    this.stats.damageMultiplier = this.combine(this.stats.damageMultiplier, value, statNature);
                    attribute('DamageMulti');
                }
                break;
            case 'Health':
                if (target === 'ActiveSkillStatTarget') {
                    this.stats.skillHealthMultiplier = this.combine(this.stats.skillHealthMultiplier, value, statNature);
                }
                else if (statNature !== 'Additive') {
                    this.stats.healthMultiplier = this.combine(this.stats.healthMultiplier, value, statNature);
                    attribute('HealthMulti');
                }
                break;
            case 'TimerSpeed':
            case 'SkillCooldownMulti': // Fallback if name matches
                if (target === 'ActiveSkillStatTarget' || statType === 'SkillCooldownMulti') {
                    // Check nature. Usually oneMinusMultiplier
                    this.stats.skillCooldownReduction = this.combine(this.stats.skillCooldownReduction, value, 'OneMinusMultiplier');
                    if (statNature === 'Multiplier' || statNature === 'OneMinusMultiplier') {
                        this.stats.skillCooldownBreakdown.tree += value;
                    }
                    attribute('SkillCooldownMulti');
                }
                break;
            case 'CriticalChance':
                this.stats.criticalChance = this.combine(this.stats.criticalChance, value, statNature);
                if (statNature === 'Multiplier' || statNature === 'Additive') {
                    this.stats.critChanceBreakdown.tree += value;
                }
                attribute('CriticalChance');
                break;
            case 'CriticalDamage':
                this.stats.criticalDamage = this.combine(this.stats.criticalDamage, value, statNature);
                if (statNature === 'Multiplier' || statNature === 'Additive') {
                    this.stats.critDamageBreakdown.tree += value;
                }
                attribute('CriticalMulti');
                break;
            case 'BlockChance':
                this.stats.blockChance = this.combine(this.stats.blockChance, value, statNature);
                attribute('BlockChance');
                break;
            case 'DoubleDamageChance':
                this.stats.doubleDamageChance = this.combine(this.stats.doubleDamageChance, value, statNature);
                if (statNature === 'Multiplier' || statNature === 'Additive') {
                    this.stats.doubleDamageBreakdown.tree += value;
                }
                attribute('DoubleDamageChance');
                break;
            case 'HealthRegen':
                this.stats.healthRegen = this.combine(this.stats.healthRegen, value, statNature);
                attribute('HealthRegen');
                break;
            case 'LifeSteal':
                this.stats.lifeSteal = this.combine(this.stats.lifeSteal, value, statNature);
                attribute('LifeSteal');
                break;
            case 'AttackSpeed':
                this.stats.attackSpeedMultiplier = this.combine(this.stats.attackSpeedMultiplier, value, statNature);
                if (statNature === 'Multiplier') {
                    this.stats.attackSpeedBreakdown.tree += value;
                }
                attribute('AttackSpeed');
                break;
            case 'Experience':
                this.stats.experienceMultiplier = this.combine(this.stats.experienceMultiplier, value, statNature);
                break;
            case 'SellPrice':
                this.stats.sellPriceMultiplier = this.combine(this.stats.sellPriceMultiplier, value, statNature);
                break;
            case 'FreebieChance':
                // Separate freebie chances by target type
                if (target === 'ForgeStatTarget') {
                    this.stats.forgeFreebieChance = this.combine(this.stats.forgeFreebieChance, value, statNature);
                }
                else if (target === 'EggStatTarget' || target === 'DungeonStatTarget') {
                    this.stats.eggFreebieChance = this.combine(this.stats.eggFreebieChance, value, statNature);
                }
                else if (target === 'MountStatTarget') {
                    this.stats.mountFreebieChance = this.combine(this.stats.mountFreebieChance, value, statNature);
                }
                break;
            case 'MaxLevel':
                if (target === 'WeaponStatTarget') {
                    this.maxLevelBonuses['Weapon'] += value;
                }
                else if (target === 'EquipmentStatTarget') {
                    const itemType = stat.itemType;
                    const typeToSlot = {
                        0: 'Helmet', 1: 'Body', 2: 'Gloves', 3: 'Necklace', 4: 'Ring', 6: 'Shoe', 7: 'Belt'
                    };
                    const slot = typeToSlot[itemType];
                    if (slot) {
                        this.maxLevelBonuses[slot] += value;
                    }
                }
                break;
        }
    }
    combine(current, added, nature) {
        switch (nature) {
            case 'Multiplier':
                return current + added;
            case 'Additive':
                return current + added;
            case 'OneMinusMultiplier':
                return 1 - (1 - current) * (1 - added);
            case 'Divisor':
                return current * added;
            default:
                return current + added;
        }
    }
    /**
     * Finalize Calculation using EXACT VERIFIED FORMULA from Verify.tsx
     *
     * Formula:
     * 1. Apply base melee (1.6x) to weapon damage in flat total
     * 2. Mount and DamageMulti/HealthMulti are ADDITIVE to each other
     * 3. MeleeDamageMulti is applied MULTIPLICATIVELY afterwards
     *
     * FinalDamage = (Flat with weapon melee) × (1 + Mount + DamageMulti) × (1 + MeleeDamageMulti) × Correction
     * FinalHealth = FlatHealth × (1 + Mount + HealthMulti) × Correction
     * Power = (DamageBeforeCorrection × 10 + HealthBeforeCorrection × 8) × Correction
     */
    finalizeCalculation() {
        const baseStats = this.parseBaseStats();
        // Compute final max levels per slot
        const baseMax = baseStats.itemBaseMaxLevel;
        const slots = ['Weapon', 'Helmet', 'Body', 'Gloves', 'Belt', 'Necklace', 'Ring', 'Shoe'];
        for (const slotKey of slots) {
            this.stats.maxItemLevels[slotKey] = baseMax + (this.maxLevelBonuses[slotKey] || 0);
        }
        const isWeaponMelee = !this.stats.isRangedWeapon;
        // 1. Apply base melee multiplier to weapon damage ONLY
        const weaponWithMelee = isWeaponMelee
            ? this.stats.weaponDamage * baseStats.meleeDamageMultiplier
            : this.stats.weaponDamage;
        // 2. Other item damage (armor, helmet, etc.) - NO melee base
        const otherItemDamage = this.stats.itemDamage - this.stats.weaponDamage;
        // 3. Flat totals (including skill passive bonuses and mount)
        const flatDamageWithMelee = this.stats.basePlayerDamage + weaponWithMelee + otherItemDamage + this.stats.petDamage + this.stats.skillPassiveDamage + this.mountDamage;
        const flatHealth = this.stats.basePlayerHealth + this.stats.itemHealth + this.stats.petHealth + this.stats.skillPassiveHealth + this.mountHealth;
        this.debugLogs.push(`Flat Stats: Damage=${flatDamageWithMelee.toFixed(0)} (skillPassive: ${this.stats.skillPassiveDamage.toFixed(0)}, mount: ${this.mountDamage.toFixed(0)}), Health=${flatHealth.toFixed(0)} (skillPassive: ${this.stats.skillPassiveHealth.toFixed(0)}, mount: ${this.mountHealth.toFixed(0)})`);
        // Seasonal fairy: converts one equipped substat pool into another. It runs before the
        // multiplier layers read the pools: a fairy can grant into DamageMulti (Lora), and
        // ApplyFairyStat writes the SecondaryStatType aggregate those layers read. Semantics from
        // FairyHelpers in the binary (see src/utils/fairies.ts): whole steps of the required
        // pool, and the cap clamps the target pool's total rather than the grant. Applied on
        // the secondary pools so the grant merges through the same additive path as substats;
        // reflect has no substat pool, so it lands on the final stat directly.
        const fairy = this.profile.misc.fairy;
        this.stats.fairyBonus = undefined;
        if (fairy?.name) {
            const fairyCfg = fairies_1.SEASON_STATS[fairy.name];
            // A flat fairy ("Gain {0}.", RequiredStatValueDivider 0) reads no required pool.
            const fairyRequired = fairyCfg.requiredStat ? this.secondaryStats[fairyCfg.requiredStat] : 0;
            const poolBefore = fairyCfg.targetStat === 'reflectChance'
                ? this.stats.reflectChance || 0
                : this.secondaryStats[fairyCfg.targetStat];
            const poolAfter = (0, fairies_1.applyFairyBonus)(fairyCfg, fairy.level, fairyRequired, poolBefore);
            if (fairyCfg.targetStat === 'reflectChance') {
                this.stats.reflectChance = poolAfter;
            }
            else {
                this.secondaryStats[fairyCfg.targetStat] = poolAfter;
            }
            this.stats.fairyBonus = {
                target: fairyCfg.targetStat,
                required: fairyRequired,
                targetPoolBefore: poolBefore,
                granted: poolAfter - poolBefore,
            };
        }
        // 4. Multiplier Layers
        // - Global/Common Layer: Tech Tree "Damage" nodes and Item "DamageMulti" secondary stats
        // The game computes Power on substat-free totals (PlayerPowerExtensions.CalculatePower
        // 0x785E258 calls Stats.WithoutSecondaryStats 0x785E500), so the item DMG%/HP% (and
        // Melee/Ranged) substats are left out of POWER ONLY. Damage/Health always include them.
        const itemDmgMulti = this.secondaryStats.damageMulti;
        const itemHpMulti = this.secondaryStats.healthMulti;
        const commonDamageMulti = this.stats.damageMultiplier + itemDmgMulti;
        const commonHealthMulti = this.stats.healthMultiplier + itemHpMulti;
        // Power-only variant of the same layer
        const commonDamageMultiPow = this.stats.damageMultiplier;
        const commonHealthMultiPow = this.stats.healthMultiplier;
        // Merge other secondary stats into final results (summing Tech Tree + Items/Pets)
        this.stats.criticalChance = this.combine(this.stats.criticalChance, this.secondaryStats.criticalChance, 'Additive');
        this.stats.criticalDamage = this.combine(this.stats.criticalDamage, this.secondaryStats.criticalDamage, 'Additive');
        this.stats.doubleDamageChance = this.combine(this.stats.doubleDamageChance, this.secondaryStats.doubleDamageChance, 'Additive');
        this.stats.blockChance = this.combine(this.stats.blockChance, this.secondaryStats.blockChance, 'Additive');
        this.stats.attackSpeedMultiplier = this.combine(this.stats.attackSpeedMultiplier, this.secondaryStats.attackSpeed, 'Multiplier');
        this.stats.healthRegen = this.combine(this.stats.healthRegen, this.secondaryStats.healthRegen, 'Multiplier');
        this.stats.lifeSteal = this.combine(this.stats.lifeSteal, this.secondaryStats.lifeSteal, 'Multiplier');
        this.stats.skillCooldownReduction = this.combine(this.stats.skillCooldownReduction, this.secondaryStats.skillCooldownMulti, 'OneMinusMultiplier');
        // Skill multipliers: SkillDamageMulti applies to both Damage and Healing of active skills.
        // The item substats sit in the game's GeneralCompounding stat layer while the tech tree
        // SkillDamage node sits in the TechTree layer (SecondaryStatLibrary / TechNodesLibrary
        // "Layer" fields, StatLayer enum in dump.cs). Contributions are bucketed per layer and the
        // buckets multiply, so tree and substats compound rather than sum.
        this.stats.skillDamageMultiplier = (1 + this.stats.skillDamageMultiplier)
            * (1 + this.secondaryStats.skillDamageMulti) - 1;
        this.stats.skillHealthMultiplier = (1 + this.stats.skillHealthMultiplier)
            * (1 + this.secondaryStats.skillHealthMulti + this.secondaryStats.skillDamageMulti) - 1;
        this.stats.moveSpeed = this.combine(this.stats.moveSpeed, this.secondaryStats.moveSpeed, 'Additive');
        // StatType 22 / 23 (Multiplier nature, default 0, Layer None): the pool total is the stat,
        // which UpdatePlayerCombatStats hands to CombatStats as is (GetPlayerStatBonusOrZero).
        this.stats.criticalDamageReduction = this.secondaryStats.criticalDamageReduction;
        this.stats.nthAttackDamageMulti = this.secondaryStats.nthAttackDamageMulti;
        this.stats.nthAttackInterval = typeof this.libs.baseConfig?.NthAttackInterval === 'number' ? this.libs.baseConfig.NthAttackInterval : 0;
        // Populate detailed breakdowns for secondary stats
        this.stats.skillDamageBreakdown.substats = this.secondaryStats.skillDamageMulti;
        this.stats.skillHealthBreakdown.substats = (this.secondaryStats.skillHealthMulti + this.secondaryStats.skillDamageMulti);
        // Apply Skill Ascension to skill multipliers (its own Ascensions stat layer)
        // Pattern: skillEffective = (1 + techBonus) * (1 + itemBonus) * skillAscension
        // At this point skillDamageMultiplier holds that compounded bonus, ascension excluded
        const skillAscDmg = this.stats.skillDamageBreakdown.ascension || 1;
        const skillAscHp = this.stats.skillHealthBreakdown.ascension || 1;
        this.stats.skillDamageMultiplier = (1 + this.stats.skillDamageMultiplier) * skillAscDmg;
        this.stats.skillHealthMultiplier = (1 + this.stats.skillHealthMultiplier) * skillAscHp;
        // Crit Damage has a base component (e.g. 1.2x)
        this.stats.critDamageBreakdown.base = baseStats.baseCritDamage;
        // - Equipment-Only Layer: Common + Forge Ascension
        // This ONLY applies to the flat damage/health from Items/Equipment.
        const equipDamageMulti = commonDamageMulti * (this.forgeAscensionDamageMulti || 1);
        const equipHealthMulti = commonHealthMulti * (this.forgeAscensionHealthMulti || 1);
        this.debugLogs.push(`Calculation Layers: CommonDmg=${commonDamageMulti.toFixed(3)}, EquipDmg=${equipDamageMulti.toFixed(3)} (Forge: +${this.forgeAscensionDamageMulti.toFixed(3)})`);
        // 5. Final Calculation by Buckets
        // (Equipment) * EquipMulti + (Base player + Systems) * CommonMulti
        // The base 10 dmg / 80 hp is a Player-target Additive node (GetBaseStats, 0x77B44DC), not
        // an Equipment one, so the Equipment-target forge ascension (Ascensions layer, resolved
        // per item in GetResolvedItemStats 0x77B3710) never reaches it.
        const equipContributionDmg = (weaponWithMelee + otherItemDamage) * equipDamageMulti;
        const equipContributionHp = this.stats.itemHealth * equipHealthMulti;
        const systemContributionDmg = (this.stats.basePlayerDamage + this.stats.petDamage + this.stats.skillPassiveDamage + this.mountDamage) * commonDamageMulti;
        const systemContributionHp = (this.stats.basePlayerHealth + this.stats.petHealth + this.stats.skillPassiveHealth + this.mountHealth) * commonHealthMulti;
        // Populate breakdowns for GENERIC Multipliers
        // Note: Tree contribution was already tracked in applyStat during collectTechTreeStats
        this.stats.damageBreakdown.substats = this.secondaryStats.damageMulti - this.stats.damageBreakdown.tree;
        // Ascension includes Forge global gear multi
        this.stats.damageBreakdown.ascension = this.forgeAscensionDamageMulti;
        this.stats.damageBreakdown.skins = this.skinDamageMulti;
        this.stats.damageBreakdown.sets = this.setDamageMulti;
        this.stats.damageBreakdown.other = 0;
        this.stats.healthBreakdown.substats = this.secondaryStats.healthMulti - this.stats.healthBreakdown.tree;
        this.stats.healthBreakdown.ascension = this.forgeAscensionHealthMulti;
        this.stats.healthBreakdown.skins = this.skinHealthMulti;
        this.stats.healthBreakdown.sets = this.setHealthMulti;
        this.stats.healthBreakdown.other = 0;
        let totalDmgBeforeGlobal = equipContributionDmg + systemContributionDmg;
        let totalHpBeforeGlobal = equipContributionHp + systemContributionHp;
        // 6. Distinct Multipliers: Skin and Sets (Multiplied to everything)
        const skinDmgFactor = 1 + this.skinDamageMulti;
        const skinHpFactor = 1 + this.skinHealthMulti;
        const setDmgFactor = this.setDamageMulti;
        const setHpFactor = this.setHealthMulti;
        const globalFactorDmg = (skinDmgFactor + setDmgFactor);
        const globalFactorHp = (skinHpFactor + setHpFactor);
        const damageAfterGlobalMultis = totalDmgBeforeGlobal * globalFactorDmg;
        const healthAfterGlobalMultis = totalHpBeforeGlobal * globalFactorHp;
        // 7. Melee/Ranged Specific Multipliers (Applied to everything at the end)
        const itemMeleeDmgMulti = this.secondaryStats.meleeDamageMulti;
        const itemRangedDmgMulti = this.secondaryStats.rangedDamageMulti;
        const specificDamageMulti = isWeaponMelee
            ? (1 + itemMeleeDmgMulti)
            : (1 + itemRangedDmgMulti);
        const finalDamage = damageAfterGlobalMultis * specificDamageMulti;
        // Parallel POWER chain: the same arithmetic without the item substats (the Melee/Ranged
        // ones included), as the game's Power.
        const equipDamageMultiPow = commonDamageMultiPow * (this.forgeAscensionDamageMulti || 1);
        const equipHealthMultiPow = commonHealthMultiPow * (this.forgeAscensionHealthMulti || 1);
        const powDmgBeforeGlobal = (weaponWithMelee + otherItemDamage) * equipDamageMultiPow
            + (this.stats.basePlayerDamage + this.stats.petDamage + this.stats.skillPassiveDamage + this.mountDamage) * commonDamageMultiPow;
        const powHpBeforeGlobal = this.stats.itemHealth * equipHealthMultiPow
            + (this.stats.basePlayerHealth + this.stats.petHealth + this.stats.skillPassiveHealth + this.mountHealth) * commonHealthMultiPow;
        const powerDamageTotal = powDmgBeforeGlobal * globalFactorDmg;
        const powerHealthTotal = powHpBeforeGlobal * globalFactorHp;
        this.debugLogs.push(`After SpecificMulti (×${specificDamageMulti.toFixed(3)}): Damage=${finalDamage.toFixed(0)}`);
        // 8. Final stats
        this.stats.totalDamage = finalDamage;
        this.stats.totalHealth = healthAfterGlobalMultis;
        // --- Attribution: base values, multiplier layers and formulas for the total views ---
        if (this.trackAttribution) {
            const line = (key, id, label, value, op, kind = 'base', detail) => {
                this.track(key, { kind, id, label, value, op, detail });
            };
            // Base player stats
            line(statAttribution_1.TOTAL_DAMAGE_KEY, 'base:player', 'Base player damage', this.stats.basePlayerDamage, 'add');
            line(statAttribution_1.TOTAL_HEALTH_KEY, 'base:player', 'Base player health', this.stats.basePlayerHealth, 'add');
            line('CriticalMulti', 'base:critDamage', 'Base critical damage', baseStats.baseCritDamage, 'add');
            // Skill passives (no card component exists for skills)
            if (this.stats.skillPassiveDamage !== 0) {
                line(statAttribution_1.TOTAL_DAMAGE_KEY, 'skill:passives', 'Skill passives', this.stats.skillPassiveDamage, 'add', 'skill');
            }
            if (this.stats.skillPassiveHealth !== 0) {
                line(statAttribution_1.TOTAL_HEALTH_KEY, 'skill:passives', 'Skill passives', this.stats.skillPassiveHealth, 'add', 'skill');
            }
            // Weapon melee base multiplier is a damage-only layer on the weapon's flat value
            if (isWeaponMelee) {
                line(statAttribution_1.TOTAL_DAMAGE_KEY, 'base:melee', `Melee weapon base (weapon flat only)`, baseStats.meleeDamageMultiplier, 'mul');
            }
            // Ordered multiplier layers, in application order
            line(statAttribution_1.TOTAL_DAMAGE_KEY, 'layer:common', 'Common multiplier (tech + damage % substats)', commonDamageMulti, 'mul', 'tech');
            line(statAttribution_1.TOTAL_HEALTH_KEY, 'layer:common', 'Common multiplier (tech + health % substats)', commonHealthMulti, 'mul', 'tech');
            if (this.forgeAscensionDamageMulti) {
                line(statAttribution_1.TOTAL_DAMAGE_KEY, 'asc:forge', 'Forge ascension (equipment only)', this.forgeAscensionDamageMulti, 'mul', 'ascension');
            }
            if (this.forgeAscensionHealthMulti) {
                line(statAttribution_1.TOTAL_HEALTH_KEY, 'asc:forge', 'Forge ascension (equipment only)', this.forgeAscensionHealthMulti, 'mul', 'ascension');
            }
            line(statAttribution_1.TOTAL_DAMAGE_KEY, 'layer:global', 'Skins + set bonuses', globalFactorDmg, 'mul', 'skin');
            line(statAttribution_1.TOTAL_HEALTH_KEY, 'layer:global', 'Skins + set bonuses', globalFactorHp, 'mul', 'skin');
            line(statAttribution_1.TOTAL_DAMAGE_KEY, 'layer:specific', isWeaponMelee ? 'Melee damage %' : 'Ranged damage %', specificDamageMulti, 'mul');
            this.trackFormula(statAttribution_1.TOTAL_DAMAGE_KEY, '(base + equipment x forgeAsc + pets/mount/skills) x common x (skins + sets) x melee|ranged %');
            this.trackFormula(statAttribution_1.TOTAL_HEALTH_KEY, '(base + equipment x forgeAsc + pets/mount/skills) x common x (skins + sets)');
        }
        // Store the Common layer for skills/pets/mounts
        // Includes ONLY: Tech Tree Damage + Item DamageMulti substats
        // EXCLUDES: Skins and Sets (per user request)
        this.stats.damageMultiplier = commonDamageMulti;
        this.stats.healthMultiplier = commonHealthMulti;
        this.stats.skinDamageMulti = skinDmgFactor - 1; // Store for UI display
        this.stats.setDamageMulti = setDmgFactor - 1; // Store for UI display
        // Also keep track of the equipment specific multiplier for UI display/item tooltips if needed
        this.stats.equipDamageMultiplier = equipDamageMulti;
        this.stats.equipHealthMultiplier = equipHealthMulti;
        this.stats.secondaryDamageMulti = this.secondaryStats.damageMulti;
        this.stats.secondaryHealthMulti = this.secondaryStats.healthMulti;
        this.stats.mountDamage = this.mountDamage;
        this.stats.mountHealth = this.mountHealth;
        this.stats.mountedDamage = this.mountDamage;
        this.stats.mountedHealth = this.mountHealth;
        this.stats.skinDamageMulti = this.skinDamageMulti;
        this.stats.skinHealthMulti = this.skinHealthMulti;
        this.stats.setDamageMulti = this.setDamageMulti;
        this.stats.setHealthMulti = this.setHealthMulti;
        this.stats.meleeDamageMultiplier = this.secondaryStats.meleeDamageMulti;
        this.stats.rangedDamageMultiplier = this.secondaryStats.rangedDamageMulti;
        const flatDamageNoMelee = this.stats.basePlayerDamage + this.stats.itemDamage + this.stats.petDamage;
        // Melee/Ranged specific damage (for display)
        // Note: For display, we use the damageMultiplier (Common) as the base
        const globalDmgDisplayFactor = this.stats.damageMultiplier * (skinDmgFactor + setDmgFactor);
        this.stats.meleeDamage = isWeaponMelee ? this.stats.totalDamage : (flatDamageWithMelee * globalDmgDisplayFactor * (1 + itemMeleeDmgMulti));
        this.stats.rangedDamage = !isWeaponMelee ? this.stats.totalDamage : (flatDamageNoMelee * globalDmgDisplayFactor * (1 + itemRangedDmgMulti));
        // --- Calculate Detailed Hit Metrics ---
        this.stats.hitDamage = finalDamage;
        this.stats.hitDamageCrit = finalDamage * this.stats.criticalDamage;
        // Calculate Buff Power Sum
        let totalBuffPower = 0;
        // SkillBuilder.IsBuff (engine/skills.ts BUFF_SKILL_TYPES).
        const BUFF_SKILLS = [...skills_1.BUFF_SKILL_TYPES];
        const equipped = this.profile.skills.equipped || [];
        const skillFactor = this.stats.skillDamageMultiplier || 1;
        // Skill values: base x (1 + DamageMulti substat) x skill multiplier (binary, CalculateValueFromStats).
        const globalFactor = 1 + (this.stats.secondaryDamageMulti || 0);
        const totalDamageMulti = skillFactor * globalFactor;
        if (this.libs.skillLibrary) {
            equipped.forEach(slot => {
                if (BUFF_SKILLS.includes(slot.id)) {
                    const skillConfig = this.libs.skillLibrary[slot.id];
                    if (skillConfig && skillConfig.DamagePerLevel) {
                        const levelIdx = Math.max(0, slot.level - 1);
                        if (skillConfig.DamagePerLevel.length > levelIdx) {
                            const baseDamage = skillConfig.DamagePerLevel[levelIdx];
                            totalBuffPower += (baseDamage * totalDamageMulti);
                        }
                    }
                }
            });
        }
        this.stats.hitDamageBuffed = finalDamage + totalBuffPower;
        this.stats.hitDamageBuffedCrit = this.stats.hitDamageBuffed * this.stats.criticalDamage;
        // --- Calculate Dynamic Buff Combinations ---
        this.stats.buffHitMetrics = [];
        const activeBuffs = [];
        const BUFF_NAME_MAPPING = {
            "Meat": "Meat",
            "Morale": "Morale",
            "Berserk": "Berserk",
            "Buff": "Buff",
            "HigherMorale": "H. Morale"
        };
        if (this.libs.skillLibrary) {
            equipped.forEach(slot => {
                if (BUFF_SKILLS.includes(slot.id)) {
                    const skillConfig = this.libs.skillLibrary[slot.id];
                    if (skillConfig && skillConfig.DamagePerLevel) {
                        const levelIdx = Math.max(0, slot.level - 1);
                        if (skillConfig.DamagePerLevel.length > levelIdx) {
                            const baseDamage = skillConfig.DamagePerLevel[levelIdx];
                            activeBuffs.push({
                                id: slot.id,
                                power: baseDamage * totalDamageMulti
                            });
                        }
                    }
                }
            });
        }
        // Generate Power Set (excluding empty set which is the normal Hit damage already shown)
        const getPowerSet = (list) => {
            const results = [];
            for (let i = 1; i < (1 << list.length); i++) {
                const subset = [];
                for (let j = 0; j < list.length; j++) {
                    if ((i >> j) & 1)
                        subset.push(list[j]);
                }
                results.push(subset);
            }
            return results;
        };
        const combinations = getPowerSet(activeBuffs);
        // Filter out the "Full" combination because it's already shown in "All Buffs Active"
        const filteredCombinations = combinations.filter(subset => subset.length < activeBuffs.length);
        // Sort combinations by number of buffs, then alphabetically
        filteredCombinations.sort((a, b) => {
            if (a.length !== b.length)
                return a.length - b.length;
            return a.map(x => x.id).join().localeCompare(b.map(x => x.id).join());
        });
        filteredCombinations.forEach(subset => {
            const name = subset.map(s => BUFF_NAME_MAPPING[s.id] || s.id).join(" + ");
            const extraDamage = subset.reduce((sum, s) => sum + s.power, 0);
            const total = finalDamage + extraDamage;
            this.stats.buffHitMetrics.push({
                name: name,
                damage: total,
                damageCrit: total * this.stats.criticalDamage
            });
        });
        // Power calculation - GHIDRA REVERSE ENGINEERED FORMULA (VERIFIED):
        // Power = ((Damage - 10) × 8 + (Health - 80)) × 3
        const powerDmgMulti = this.stats.powerDamageMultiplier || 8.0;
        const baseDmg = this.stats.basePlayerDamage; // 10.0
        const baseHp = this.stats.basePlayerHealth; // 80.0
        // Power comes from the parallel power chain (item DMG%/HP% and Melee/Ranged substats left
        // out), while the displayed damage/health always include those substats.
        const basePower = ((powerDamageTotal - baseDmg) * powerDmgMulti + (powerHealthTotal - baseHp)) * 3;
        this.stats.power = Math.round(basePower);
        // Attribution: Power is a formula over the two totals, not a sum of sources.
        // Record the two inputs and the constants; the Damage/Health modals hold the detail.
        if (this.trackAttribution) {
            this.track(statAttribution_1.TOTAL_POWER_KEY, {
                kind: 'base', id: 'power:damage', label: 'Total damage (above base)', op: 'add',
                value: powerDamageTotal - baseDmg, detail: `x${powerDmgMulti} - see Total Damage for its sources`
            });
            this.track(statAttribution_1.TOTAL_POWER_KEY, {
                kind: 'base', id: 'power:health', label: 'Total health (above base)', op: 'add',
                value: powerHealthTotal - baseHp, detail: 'see Total Health for its sources'
            });
            this.track(statAttribution_1.TOTAL_POWER_KEY, {
                kind: 'base', id: 'power:scale', label: 'Power scaling constant', value: 3, op: 'mul'
            });
            this.trackFormula(statAttribution_1.TOTAL_POWER_KEY, `((Damage - ${baseDmg}) x ${powerDmgMulti} + (Health - ${baseHp})) x 3`);
        }
        // Move Speed: the PlayerMoveSpeed tech/clan node plus the substat pool. Both are
        // Multiplier-nature contributions on the game's base 2.0 (the engine applies the base).
        this.stats.moveSpeed = (this.techModifiers['PlayerMoveSpeed'] || 0) + this.secondaryStats.moveSpeed;
        this.stats.attackRangeBonus = this.techModifiers['PlayerAttackRange'] || 0;
        // Conditional battle-context nodes: collected like every other node, but the game only
        // applies them inside the matching battle (StatCondition), so they live in their own
        // bucket for the engine's mode adapters. Dungeon type -> condition mapping is the
        // binary's DungeonSource: hammer -> HammerThief, skill -> GhostTown, egg -> Invasion,
        // potion -> ZombieRush.
        const ctx = (dmgKey, hpKey) => ({
            dmg: this.techModifiers[dmgKey] || 0,
            hp: this.techModifiers[hpKey] || 0,
        });
        this.stats.contextBonuses = {
            mission: ctx('MissionDamage', 'MissionHealth'),
            clanWar: ctx('ClanWarDamage', 'ClanWarHealth'),
            league: ctx('LeagueBattleDamage', 'LeagueBattleHealth'),
            dungeon: {
                hammer: ctx('HammerThiefDungeonDamage', 'HammerThiefDungeonHealth'),
                skill: ctx('GhostTownDungeonDamage', 'GhostTownDungeonHealth'),
                egg: ctx('InvasionDungeonDamage', 'InvasionDungeonHealth'),
                potion: ctx('ZombieRushDungeonDamage', 'ZombieRushDungeonHealth'),
            },
        };
        this.stats.experienceMultiplier = this.combine(this.stats.experienceMultiplier, 0, 'Multiplier');
        this.debugLogs.push(`FINAL: Damage=${this.stats.totalDamage.toFixed(0)}, Health=${this.stats.totalHealth.toFixed(0)}, Power=${this.stats.power.toFixed(0)}`);
        // ---------------------------------------------------------------- weapon cadence
        const critMult = 1 + Math.min(this.stats.criticalChance, 1) * (this.stats.criticalDamage - 1);
        const doubleMult = 1 + Math.min(this.stats.doubleDamageChance, 1);
        // Theoretical (continuous) attack rate: AttackDuration / speed, doubles as extra hits.
        const simpleAps = 1 / (this.stats.weaponAttackDuration / this.stats.attackSpeedMultiplier);
        const theoHitsPerSecond = simpleAps * doubleMult;
        // REAL-TIME STEPPED CADENCE. Reverse-engineered from libil2cpp.so (AttacksSystem.HandleUnits
        // 0x77F3D34, build 2026_10_08_09_03): 10 sim-ticks/s, one continuous AttackTimer. The single
        // cycle is WINDUP-INDEPENDENT (ceil(AttackDuration/inc)+1 ticks); a double re-seeds the timer
        // to floor(0.75*windup) from scratch, so the double cycle is
        // ceil(W/inc) + ceil((D - floor(0.75W))/inc) + 1 ticks. See constants.ts / docs/attack-timing.md.
        // Projectiles do not change the steady state: one impact per shot, the travel is a constant lag.
        const speedMult = this.stats.attackSpeedMultiplier;
        const baseDuration = this.stats.weaponAttackDuration || 1.5;
        const baseWindup = this.stats.weaponWindupTime || 0.5;
        const steppedCycle = (0, constants_1.attackIntervalSeconds)(speedMult, baseDuration);
        const doubleHitCycle = (0, constants_1.doubleCycleSeconds)(speedMult, baseWindup, baseDuration);
        this.stats.doubleHitDelay = baseWindup * 0.25; // theoretical (unstepped) re-climb, display only
        // Steady-state hit rate: (1 + d) hits per ((1 - d) * single + d * double) seconds.
        const dChance = Math.min(this.stats.doubleDamageChance, 1);
        const weightedAps = (0, constants_1.weaponHitsPerSecond)(speedMult, baseWindup, baseDuration, dChance);
        this.stats.realCycleTime = steppedCycle;
        this.stats.realDoubleHitCycle = doubleHitCycle;
        this.stats.realAps = weightedAps;
        this.stats.realDoubleHitAps = 2 / doubleHitCycle; // Stats only for pure double hit phase
        // ---------------------------------------------------------------- skills
        // Timing is the engine's exact tick math (src/engine/skills.ts): every phase costs
        // max(1, ceil(micro / 99999)) ticks, the cast period is active + cooldown (CDR scales only
        // the cooldown), steady state (the 4.0 s initial charge is left out).
        // Damage per cast is what one static target really receives (skillYieldPerCast runs the
        // engine's own builders: Rain of Arrows 10 of 15 pulses, the Drone's flight and shots...).
        // Buffs add their Damage to every weapon hit while active (crit applies, so does lifesteal)
        // and grant their Health ONCE per activation.
        this.stats.skillDps = 0;
        this.stats.skillBuffDps = 0;
        this.stats.theoreticalSkillBuffDps = 0;
        this.stats.skillHps = 0;
        this.stats.skillBreakdown = [];
        const engagementRange = (this.stats.weaponAttackRange || 0.3) + (this.stats.attackRangeBonus || 0);
        if (this.libs.skillLibrary) {
            this.profile.skills.equipped.forEach((skill) => {
                const skillData = this.libs.skillLibrary[skill.id];
                if (!skillData)
                    return;
                // Level is 0-based in the game; each array is indexed on its own (as skillSpecs).
                const levelIdx = skill.level - 1;
                const at = (arr) => (arr && levelIdx >= 0 && levelIdx < arr.length ? arr[levelIdx] : 0);
                const baseSkillDmg = at(skillData.DamagePerLevel);
                const baseSkillHeal = at(skillData.HealthPerLevel);
                if (baseSkillDmg <= 0 && baseSkillHeal <= 0)
                    return;
                // Cooldown x (1 - CDR): no floor in the game.
                const finalCd = (skillData.Cooldown || 0) * (1 - this.stats.skillCooldownReduction);
                const activeDuration = skillData.ActiveDuration || 0;
                const cycleTicks = (0, skills_1.skillCycleTicks)(finalCd, activeDuration);
                const cycleSeconds = cycleTicks * 0.1;
                // Skill layer (1 + tech + items) * ascension times the DamageMulti/HealthMulti
                // substat layer, as the binary applies them to active skills (see skillSpecs).
                const damage = baseSkillDmg * this.stats.skillDamageMultiplier * (1 + (this.stats.secondaryDamageMulti || 0));
                const health = baseSkillHeal * this.stats.skillHealthMultiplier * (1 + (this.stats.secondaryHealthMulti || 0));
                const engineId = String(skillData.Type ?? skill.id);
                const isBuff = skills_1.BUFF_SKILL_TYPES.has(engineId);
                const entry = {
                    id: String(skill.id), isBuff, damage, health, cooldown: finalCd, activeDuration,
                    cycleSeconds, castsPerMinute: 600 / cycleTicks, uptime: 0, yieldPerCast: 0,
                    dps: 0, theoreticalDps: 0, hps: 0,
                };
                if (isBuff) {
                    entry.uptime = (0, skills_1.buffActiveTicks)(activeDuration) / cycleTicks;
                    // Damage part filled in below, once the weapon's real hit rate is known.
                    // Health: the activation grant (an upper bound: it clamps to max HP), plus regen on
                    // the raised HpMaxNoMulti while the buff is up.
                    entry.hps = health / cycleSeconds + health * this.stats.healthRegen * entry.uptime;
                }
                else if (damage > 0) {
                    entry.yieldPerCast = (0, skillYield_1.skillYieldPerCast)(engineId, activeDuration, engagementRange);
                    entry.dps = (damage * entry.yieldPerCast) / cycleSeconds;
                    entry.theoreticalDps = entry.dps;
                }
                this.stats.skillBreakdown.push(entry);
            });
        }
        // Nth attack (2026_10_27_09_45, ExecuteAttack 0x782FC90): every NthAttackInterval-th
        // attack's stats copy deals Dmg x (1 + NthAttackDamageMulti), buffs included, so on
        // average a weapon hit deals x (1 + multi / interval). The battle engine applies it per
        // attack (scene.ts); this keeps the formula that ranks builds in step with it.
        const nthFactor = this.stats.nthAttackInterval >= 1 ? 1 + (this.stats.nthAttackDamageMulti || 0) / this.stats.nthAttackInterval : 1;
        // AVERAGE WEAPON DPS (Theoretical - used for simple summary)
        this.stats.weaponDps = this.stats.totalDamage * theoHitsPerSecond * critMult * nthFactor;
        this.stats.realWeaponDps = this.stats.totalDamage * weightedAps * critMult * nthFactor;
        for (const e of this.stats.skillBreakdown) {
            if (e.isBuff) {
                e.dps = e.damage * weightedAps * critMult * nthFactor * e.uptime;
                e.theoreticalDps = e.damage * theoHitsPerSecond * critMult * nthFactor * e.uptime;
                this.stats.skillBuffDps += e.dps;
                this.stats.theoreticalSkillBuffDps += e.theoreticalDps;
            }
            else {
                this.stats.skillDps += e.dps;
            }
            this.stats.skillHps += e.hps;
        }
        // Mirror-enemy assumption for reflect: their hit is your hit, their pace is yours.
        const reflectEnemyDph = this.stats.totalDamage > 0 ? this.stats.totalDamage : 1e10;
        this.stats.reflectDps = (this.stats.reflectChance || 0) * reflectEnemyDph * simpleAps;
        this.stats.averageTotalDps = this.stats.weaponDps + this.stats.skillDps + this.stats.theoreticalSkillBuffDps + this.stats.reflectDps;
        this.stats.realReflectDps = (this.stats.reflectChance || 0) * reflectEnemyDph * weightedAps;
        this.stats.realTotalDps = this.stats.realWeaponDps + this.stats.skillDps + this.stats.skillBuffDps + this.stats.realReflectDps;
        // --- HPS CALCULATION (Theoretical vs Real-Time) ---
        const regen = this.stats.totalHealth * this.stats.healthRegen;
        const skills = this.stats.skillHps;
        // No block term: BattleSystem.ApplyDmg (RVA 0x77F4BD0) applies block only to incoming
        // damage and heals lifesteal with FD6.Min(Hp + heal, HpMax), so block never scales
        // healing. These are upper bounds: healing past max HP is lost in the game.
        // Lifesteal heals on every weapon hit, buff damage included (the buff is part of the
        // hit's Dmg); skill damage carries no lifesteal (its snapshot is Dmg only).
        // Theoretical HPS (based on Theoretical Weapon DPS)
        const lifestealTheo = (this.stats.weaponDps + this.stats.theoreticalSkillBuffDps) * this.stats.lifeSteal;
        this.stats.theoreticalTotalHps = regen + lifestealTheo + skills;
        // Real-Time HPS (based on Real Weapon DPS)
        const lifestealReal = (this.stats.realWeaponDps + this.stats.skillBuffDps) * this.stats.lifeSteal;
        this.stats.lifestealHps = lifestealReal;
        this.stats.theoreticalLifestealHps = lifestealTheo;
        this.stats.realTotalHps = regen + lifestealReal + skills;
        this.debugLogs.push(`FINAL DPS: Weapon=${this.stats.weaponDps.toFixed(0)}, RealWeapon=${this.stats.realWeaponDps.toFixed(0)}, Total=${this.stats.averageTotalDps.toFixed(0)}`);
        this.debugLogs.push(`FINAL HPS: Theo=${this.stats.theoreticalTotalHps.toFixed(0)}, Real=${this.stats.realTotalHps.toFixed(0)}`);
        this.publishAttribution();
    } // end finalizeCalculation
    /**
     * Attach attribution to the result. Assigned by reference (never cloned) so the SourceRef
     * entries keep pointing at live profile objects.
     */
    publishAttribution() {
        if (!this.trackAttribution)
            return;
        // The Damage/Health totals always include the item DMG%/HP%/Melee/Ranged substats, so
        // their attribution entries stay listed (only Power leaves them out).
        this.stats.attribution = this.attribution;
    }
} // end class
exports.StatEngine = StatEngine;
function calculateStats(profile, libs, opts) {
    const engine = new StatEngine(profile, libs, opts?.attribution === true);
    if (typeof window !== 'undefined') {
        window.debugCalculator = engine;
    }
    return engine.calculate();
}

},"utils/clanTechStacking.js":function(module,exports,require){
"use strict";
/**
 * How a clan tech node stacks with the personal tech tree.
 *
 * The game keeps every stat contribution in buckets keyed by StatLayer: values inside one layer
 * add up, layers multiply, so a stat ends up as  prod over layers of (1 + sum of that layer).
 * The aggregation code is identical in 2026_09 and 2026_10; what changed is the layer:
 *
 *   up to 2026_09   a clan node and the personal node of the same type were the same StatNode
 *                   (same TechNodesLibrary entry, Layer TechTree), so they summed:
 *                       1 + personal + clan
 *   from 2026_10    GuildTechTreeHelpers.ComputeBonus passes every clan node through the new
 *                   ToClanLayer (0x78227C8), which moves Damage/Health Multiplier nodes to the new
 *                   StatLayer.ClanTechTree (5). They now compound:
 *                       (1 + personal) * (1 + clan)
 *                   Every other nature/type (Bonus, TimerSpeed, MaxCount, ...) keeps its config
 *                   layer and still adds.
 *
 * The flag is stamped per node type on the reconstructed TechTreeLibrary (see useGameData). Only
 * the current rule is modelled: players always run the latest game build.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.INFINITE_CLAN_LEVEL_LIMIT = void 0;
exports.goesToClanLayer = goesToClanLayer;
exports.combineTechAndClan = combineTechAndClan;
exports.personalTechShare = personalTechShare;
exports.mergeClanModifiers = mergeClanModifiers;
exports.clanNodeValueAtLevel = clanNodeValueAtLevel;
exports.isInfiniteClanNode = isInfiniteClanNode;
exports.clanNodeMaxLevel = clanNodeMaxLevel;
exports.clanNodeCaps = clanNodeCaps;
/** ToClanLayer's test: StatNature Multiplier and StatType Damage or Health. */
function goesToClanLayer(statNode) {
    const u = statNode?.UniqueStat;
    return u?.StatNature === 'Multiplier' && (u.StatType === 'Damage' || u.StatType === 'Health');
}
/**
 * Personal + clan for one node type, as a single "+x" modifier that consumers apply as
 * `1 + modifier`. `ownLayer` comes from TechTreeLibrary[type].ClanTechTreeLayer.
 */
function combineTechAndClan(personal, clan, ownLayer) {
    if (!clan)
        return personal;
    return ownLayer ? (1 + personal) * (1 + clan) - 1 : personal + clan;
}
/**
 * Inverse of combineTechAndClan: the personal-tree share of a merged modifier. Used by the stat
 * hovers, which show the personal tree and the clan tree as two separate factors.
 */
function personalTechShare(merged, clan, ownLayer = true) {
    if (!clan)
        return merged;
    return ownLayer ? (1 + merged) / (1 + clan) - 1 : merged - clan;
}
/**
 * Folds per-type clan sums into a personal modifier map, in place. All clan points of one type
 * form one bucket (the game keys contributions by node), so sum them before calling this.
 */
function mergeClanModifiers(modifiers, clanSums, techTreeLibrary) {
    for (const [type, clan] of Object.entries(clanSums)) {
        const ownLayer = !!techTreeLibrary?.[type]?.ClanTechTreeLayer;
        modifiers[type] = combineTechAndClan(modifiers[type] || 0, clan, ownLayer);
    }
}
/**
 * A clan node's value at a level, as GuildTechTreeUpgradeLibrary.ValueAtLevel (0x7821CCC):
 *   infinite node past the cap   ValuePerLevel * MaxLevel + ValuePerInfiniteLevel * (level - MaxLevel)
 *   otherwise                    ValuePerLevel * clamp(level, 0, MaxLevel)
 * Only nodes with a ValuePerInfiniteLevel keep growing; every other node stops at MaxLevel.
 */
function clanNodeValueAtLevel(def, level) {
    if (!def || level <= 0)
        return 0;
    const perLevel = def.ValuePerLevel || 0;
    const maxLevel = def.MaxLevel || 0;
    const perInfinite = def.ValuePerInfiniteLevel;
    if (perInfinite != null && maxLevel > 0 && level > maxLevel) {
        return perLevel * maxLevel + perInfinite * (level - maxLevel);
    }
    return perLevel * (maxLevel > 0 ? Math.min(level, maxLevel) : level);
}
/** Upper bound the editors accept on an unlocked infinite node. The game has none. */
exports.INFINITE_CLAN_LEVEL_LIMIT = 9999;
/** A node with a ValuePerInfiniteLevel keeps levelling past MaxLevel once the tree is maxed. */
function isInfiniteClanNode(def) {
    return def?.ValuePerInfiniteLevel != null;
}
/** GuildTechTreeUpgradeLibrary MaxLevel; a node missing from the config has no levels (0). */
function clanNodeMaxLevel(def) {
    const max = def?.MaxLevel;
    return typeof max === 'number' && max > 0 ? Math.floor(max) : 0;
}
function levelOf(levels, globalId) {
    if (!levels)
        return 0;
    if (levels instanceof Map)
        return levels.get(globalId) ?? 0;
    return Number(levels[globalId]) || 0;
}
/**
 * Per-node level caps for a clan tree, keyed by flattened globalId (category order x Nodes[], the
 * numbering every clan screen uses).
 *
 * GuildTechTreeHelpers.IsInfinite (0x78223F4) = IsTechTreeMaxed(guild) && ValuePerInfiniteLevel
 * is set: a node may only go past MaxLevel once EVERY node of the tree has reached its MaxLevel.
 * Until then each node caps at MaxLevel; afterwards the infinite nodes are open-ended.
 */
function clanNodeCaps(positionLibrary, upgradeLibrary, levels) {
    const caps = new Map();
    const nodes = [];
    if (!positionLibrary)
        return { caps, treeMaxed: false };
    let globalId = 0;
    for (const category of Object.keys(positionLibrary)) {
        for (const type of positionLibrary[category]?.Nodes || []) {
            nodes.push({ globalId, def: upgradeLibrary?.[type] });
            globalId += 1;
        }
    }
    const treeMaxed = nodes.length > 0 && nodes.every(n => levelOf(levels, n.globalId) >= clanNodeMaxLevel(n.def));
    for (const n of nodes) {
        const max = clanNodeMaxLevel(n.def);
        caps.set(n.globalId, treeMaxed && isInfiniteClanNode(n.def) ? exports.INFINITE_CLAN_LEVEL_LIMIT : max);
    }
    return { caps, treeMaxed };
}

},"utils/fairies.js":function(module,exports,require){
"use strict";
/**
 * Fairies: the seasonal LiveOps feature added in 2.9.0. Mechanics verified from
 * libil2cpp.so build 2026_09_02_09_08:
 *
 *   FairyHelpers.CalculateRawBonus (RVA 0x775203C; 0x7804B9C in build 2026_10_08_09_03):
 *     required = Stats.GetDisplayedSecondaryTotal (0x7864100): the sum of each line rounded by
 *                SecondaryStatHelper.RoundToDisplayResolution, i.e. the values the game shows
 *     steps    = FloorToInt(required / RequiredStatValueDivider + MultipleTolerance), then |steps|
 *                (MultipleTolerance = Ratio1000(1) = 0.001, FairyHelpers .cctor 0x7804D80)
 *     perStep  = TargetStatBonus + TargetStatBonusPerLevel * (level - 1)
 *     raw      = |steps| * perStep
 *
 *   FairyHelpers.ApplyFairyStat (RVA 0x7751CA0; 0x7804818 in build 2026_10_08_09_03):
 *     when raw != 0 the target's secondary-stat pool becomes
 *     min(poolTotal + raw, TargetStatTotalCap) -- the cap clamps the POOL TOTAL, not the
 *     grant (so a pool already above the cap is pulled down to it), and both required and
 *     target totals live in the game's SecondaryStatType aggregate (item/pet substats), which
 *     maps to statEngine's secondaryStats pools. Called from CalculateTotalStats (0x77B3AF0),
 *     so it applies in every mode, PvP snapshots included.
 *
 * The per-fairy rows (FairyStatLibrary) are NOT in the client config archive: they arrive
 * inside FairiesEventConfig.Stats with the live event (ServerGameConfig LiveOps template).
 * SEASON_STATS reads one of two transcribed tables, by the UTC clock (NEW_SEASON_FROM). Both
 * must be re-checked each season.
 *   SEASON_2026_09: the event live from 2026-09-07 09:30 to 2026-11-02 18:00 UTC
 *     (FairiesEventConfig.Stats as the server sent it on 2026-11-01). Base equals growth.
 *   SEASON_2026_11: read in game on 2026-11-03 (Choose your Fairy screen and the Lv. 1 fairy
 *     panels, which show the per-level growth in green): Mira -4.5% (+0.5%) incoming Critical
 *     Damage per -4% Skill Cooldown, total capped at 70%; Tira +5.5% (+0.5%) Damage per +10%
 *     Health; Lora +30% (+10%) Damage on every 5th attack, flat. With base + growth x (level - 1)
 *     level 20 is 14%, 15% and 220%, the values of the official Discord teaser.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FAIRY_MULTIPLE_TOLERANCE = exports.presetsFileName = exports.presetsFileBase = exports.presetPerfections = exports.PRESET_PERFECTIONS = exports.SEASON_STATS = exports.isNewSeason = exports.NEW_SEASON_FROM = exports.FAIRY_MAX_LEVEL = exports.FAIRIES = void 0;
exports.fairyPerStep = fairyPerStep;
exports.fairyRawBonus = fairyRawBonus;
exports.fairyGranted = fairyGranted;
exports.fairySummary = fairySummary;
exports.applyFairyBonus = applyFairyBonus;
exports.FAIRIES = [
    { name: 'Lora', texture: 'FairyIconLora.png' },
    { name: 'Mira', texture: 'FairyIconMira.png' },
    { name: 'Tira', texture: 'FairyIconTira.png' },
];
/** Only for the screenshot card reader (ocr/cardReader.ts), which gets no configs: the top level of FairyUpgradesLibrary (levels 2..20 in 2026_10_08_09_03). UI code reads the library. */
exports.FAIRY_MAX_LEVEL = 20;
const SEASON_2026_09 = {
    Mira: {
        targetStat: 'criticalChance',
        targetLabel: 'Critical Chance',
        targetStatBonus: 0.01,
        targetStatBonusPerLevel: 0.01,
        requiredStat: 'skillDamageMulti',
        requiredLabel: 'Skill Damage',
        requiredStatValueDivider: 0.15,
        targetStatTotalCap: 0.8,
    },
    Tira: {
        targetStat: 'blockChance',
        targetLabel: 'Block Chance',
        targetStatBonus: 0.0025,
        targetStatBonusPerLevel: 0.0025,
        requiredStat: 'skillCooldownMulti',
        requiredLabel: 'Skill Cooldown',
        requiredStatValueDivider: 0.01,
        requiredStatIsReduction: true,
        targetStatTotalCap: 0.3,
    },
    Lora: {
        targetStat: 'reflectChance',
        targetLabel: 'Reflect Chance',
        targetStatBonus: 0.0075,
        targetStatBonusPerLevel: 0.0075,
        requiredStat: 'healthMulti',
        requiredLabel: 'Health',
        requiredStatValueDivider: 0.1,
        targetStatTotalCap: 0.3,
    },
};
const SEASON_2026_11 = {
    Mira: {
        targetStat: 'criticalDamageReduction',
        targetLabel: 'Incoming Critical Damage Reduction',
        targetStatBonus: 0.045,
        targetStatBonusPerLevel: 0.005,
        requiredStat: 'skillCooldownMulti',
        requiredLabel: 'Skill Cooldown',
        requiredStatValueDivider: 0.04,
        requiredStatIsReduction: true,
        targetStatTotalCap: 0.7,
    },
    Tira: {
        targetStat: 'damageMulti',
        targetLabel: 'Damage',
        targetStatBonus: 0.055,
        targetStatBonusPerLevel: 0.005,
        requiredStat: 'healthMulti',
        requiredLabel: 'Health',
        requiredStatValueDivider: 0.1,
        targetStatTotalCap: null,
    },
    Lora: {
        targetStat: 'nthAttackDamageMulti',
        targetLabel: 'Damage on every 5th attack',
        targetStatBonus: 0.3,
        targetStatBonusPerLevel: 0.1,
        requiredStat: null,
        requiredLabel: '',
        requiredStatValueDivider: 0,
        targetStatTotalCap: null,
    },
};
/** When SEASON_2026_11 takes over: 2026-11-03 00:00 UTC. */
exports.NEW_SEASON_FROM = Date.UTC(2026, 10, 3);
/**
 * VITE_NEW_FAIRIES_NOW=1 shows the new season at once: in the gitignored .env.local for local
 * checks, or in the environment of scripts/build_presets.ts (read by its worker threads too).
 */
const FORCE_NEW_SEASON = ({env:{BASE_URL:'/fm/'},url:''}).env?.VITE_NEW_FAIRIES_NOW === '1'
    || (typeof process !== 'undefined' && process.env?.VITE_NEW_FAIRIES_NOW === '1');
const isNewSeason = (now = Date.now()) => FORCE_NEW_SEASON || now >= exports.NEW_SEASON_FROM;
exports.isNewSeason = isNewSeason;
const currentSeason = () => ((0, exports.isNewSeason)() ? SEASON_2026_11 : SEASON_2026_09);
/** The season's table, read again at every access so a page left open switches at NEW_SEASON_FROM. */
exports.SEASON_STATS = new Proxy({}, {
    get: (_, k) => currentSeason()[k],
    has: (_, k) => k in currentSeason(),
    ownKeys: () => Reflect.ownKeys(currentSeason()),
    getOwnPropertyDescriptor: (_, k) => Reflect.getOwnPropertyDescriptor(currentSeason(), k),
});
/**
 * The preset builds files of a config version. Built on SEASON_2026_11 once it is live
 * (scripts/build_presets.ts run with those fairies), at each substat perfection of
 * PRESET_PERFECTIONS; ProfilePresets.json (100% only) otherwise.
 */
/** The first version whose builds were searched with the 2026_11 season; later versions are built the same way. */
const FIRST_NEW_SEASON_PRESETS = '2026_10_27_09_45';
/** Substat perfections (% of the top roll) the preset builds are searched at, for a season with them. */
exports.PRESET_PERFECTIONS = [80, 85, 90, 95, 100];
const newSeasonPresets = (version, now) => !!version && (0, exports.isNewSeason)(now) && version >= FIRST_NEW_SEASON_PRESETS;
/** The perfections a version's preset builds come in. */
const presetPerfections = (version, now = Date.now()) => newSeasonPresets(version, now) ? exports.PRESET_PERFECTIONS : [100];
exports.presetPerfections = presetPerfections;
/** "ProfilePresets.json", "ProfilePresets.fairies_2026_11.p90.json": the file of a version at a perfection. */
const presetsFileBase = (newSeason, perfection = 100) => `${newSeason ? 'ProfilePresets.fairies_2026_11' : 'ProfilePresets'}${perfection < 100 ? `.p${perfection}` : ''}.json`;
exports.presetsFileBase = presetsFileBase;
const presetsFileName = (version, perfection = 100, now = Date.now()) => {
    const ok = (0, exports.presetPerfections)(version, now).includes(perfection) ? perfection : 100;
    return (0, exports.presetsFileBase)(newSeasonPresets(version, now), ok);
};
exports.presetsFileName = presetsFileName;
/** The bonus one step grants at a given fairy level (binary: base + growth x (level - 1)). */
function fairyPerStep(cfg, level) {
    return cfg.targetStatBonus + cfg.targetStatBonusPerLevel * (Math.max(1, level) - 1);
}
/** FairyHelpers.MultipleTolerance: Ratio1000(1), added before the floor. */
exports.FAIRY_MULTIPLE_TOLERANCE = 0.001;
/**
 * CalculateRawBonus (0x783E894 in 2026_10_27_09_45): HasRequiredStat is
 * RequiredStatValueDivider != 0. Without it the fairy is flat ("Gain {0}."): the level's bonus,
 * whatever is equipped (GetBonusAtLevel 0x783EAA0). With it, whole steps of the displayed
 * required total, with the game's tolerance, and nothing when that total is 0.
 */
function fairyRawBonus(cfg, level, requiredTotal) {
    if (!cfg.requiredStatValueDivider)
        return fairyPerStep(cfg, level);
    if (requiredTotal === 0)
        return 0;
    const steps = Math.abs(Math.floor(requiredTotal / cfg.requiredStatValueDivider + exports.FAIRY_MULTIPLE_TOLERANCE));
    return steps * fairyPerStep(cfg, level);
}
/** What a raw grant actually adds to a pool at `targetBefore`, after the optional cap. */
function fairyGranted(cfg, raw, targetBefore) {
    if (raw <= 0)
        return 0;
    const total = targetBefore + raw;
    const after = cfg.targetStatTotalCap === null ? total : Math.min(total, cfg.targetStatTotalCap);
    return Math.max(0, after - targetBefore);
}
/** "+X Target" (flat) or "+X Target per +Y Required equipped", plus ", cap +Z" when capped. */
function fairySummary(cfg, level, pct) {
    const gain = `+${pct(fairyPerStep(cfg, level))} ${cfg.targetLabel}`;
    const per = cfg.requiredStatValueDivider && cfg.requiredStat
        ? ` per ${cfg.requiredStatIsReduction ? '-' : '+'}${pct(cfg.requiredStatValueDivider)} ${cfg.requiredLabel} equipped`
        : '';
    const cap = cfg.targetStatTotalCap === null ? '' : `, cap +${pct(cfg.targetStatTotalCap)}`;
    return gain + per + cap;
}
/** ApplyFairyStat: a non-zero raw grant lands in the pool, whose total is clamped to the cap. */
function applyFairyBonus(cfg, level, requiredTotal, currentTargetTotal) {
    const raw = fairyRawBonus(cfg, level, requiredTotal);
    if (raw === 0)
        return currentTargetTotal;
    const total = currentTargetTotal + raw;
    return cfg.targetStatTotalCap === null ? total : Math.min(total, cfg.targetStatTotalCap);
}

},"utils/ascensionUtils.js":function(module,exports,require){
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveTextureVersion = resolveTextureVersion;
exports.getAscensionTexturePath = getAscensionTexturePath;
exports.getAnvilTexturePath = getAnvilTexturePath;
exports.getNormalizedTarget = getNormalizedTarget;
const assetVersions_json_1 = __importDefault(require("data/assetVersions.json"));
/**
 * Texture sheets are shipped per game-data version, but a config version does not always come with
 * one: a server side config retune produces a new config id while the client build, and therefore
 * every sprite sheet, is unchanged. Ten of the config versions in versions.json have no Texture2D
 * folder at all, and until this resolver existed selecting one of them pointed every sprite at a
 * path that 404s.
 *
 * So a config version is mapped to the newest texture version at or below it. Same client build
 * means identical sheets, and an older sheet is always better than a broken image.
 *
 * The folder list comes from src/data/assetVersions.json, which `npm run update-configs`
 * regenerates from the folders under `public/Texture2D` (it runs before dev and build), so a new
 * texture drop is picked up without touching this file.
 */
const TEXTURE_VERSIONS = assetVersions_json_1.default.texture;
/**
 * The texture folder to use for a given config version: the newest one at or below it, or the
 * oldest available when the config version predates every sheet we ship.
 *
 * Folder names are zero padded timestamps, so a plain string comparison is a date comparison.
 */
function resolveTextureVersion(version) {
    if (!version)
        return undefined;
    if (TEXTURE_VERSIONS.includes(version))
        return version;
    let best;
    for (const candidate of TEXTURE_VERSIONS) {
        if (candidate <= version)
            best = candidate;
    }
    return best ?? TEXTURE_VERSIONS[0];
}
function getAscensionTexturePath(baseTexture, ascensionLevel, version) {
    const baseUrl = ({env:{BASE_URL:'/fm/'},url:''}).env.BASE_URL;
    const textureVersion = resolveTextureVersion(version);
    const versionPath = textureVersion ? `${textureVersion}/` : '';
    const textureBase = `${baseUrl}Texture2D/${versionPath}`;
    // Icons sheet doesn't have ascended versions, always return standard
    if (baseTexture === 'Icons')
        return `${textureBase}Icons.png`;
    if (ascensionLevel === 1)
        return `${textureBase}Mega${baseTexture}.png`;
    if (ascensionLevel === 2)
        return `${textureBase}Ultra${baseTexture}.png`;
    if (ascensionLevel === 3)
        return `${textureBase}Apex${baseTexture}.png`;
    return `${textureBase}${baseTexture}.png`;
}
function getAnvilTexturePath(ascensionLevel, version) {
    const baseUrl = ({env:{BASE_URL:'/fm/'},url:''}).env.BASE_URL;
    const textureVersion = resolveTextureVersion(version);
    const versionPath = textureVersion ? `${textureVersion}/` : '';
    const textureBase = `${baseUrl}Texture2D/${versionPath}`;
    if (ascensionLevel === 1)
        return `${textureBase}Anvil _.png`;
    if (ascensionLevel === 2)
        return `${textureBase}Anvil __.png`;
    if (ascensionLevel === 3)
        return `${textureBase}Anvil ___.png`;
    return `${textureBase}Anvil.png`;
}
function getNormalizedTarget(statNode) {
    if (!statNode)
        return {};
    if (statNode.StatTarget) {
        return {
            $type: statNode.StatTarget.$type,
            ItemType: statNode.StatTarget.ItemType,
            DungeonType: statNode.StatTarget.DungeonType,
            CurrencyType: statNode.StatTarget.CurrencyType,
        };
    }
    if (statNode.Target) {
        const kind = statNode.Target.Kind;
        const qualifiers = statNode.Target.Qualifiers || [];
        const condition = statNode.Condition || "None";
        const getQualifierValue = (typeStr) => {
            const q = qualifiers.find((x) => x.Type === typeStr);
            return q ? q.Value : undefined;
        };
        const itemTypeVal = getQualifierValue("ItemType");
        const dungeonTypeVal = getQualifierValue("DungeonType");
        const currencyTypeVal = getQualifierValue("CurrencyType");
        let type;
        switch (kind) {
            case "Player":
                if (condition === "Melee") {
                    type = "PlayerMeleeOnlyStatTarget";
                }
                else if (condition === "Ranged") {
                    type = "PlayerRangedOnlyStatTarget";
                }
                else {
                    type = "PlayerStatTarget";
                }
                break;
            case "Equipment":
                if (itemTypeVal === 5) {
                    type = "WeaponStatTarget";
                }
                else {
                    type = "EquipmentStatTarget";
                }
                break;
            case "Forge":
                type = "ForgeStatTarget";
                break;
            case "ActiveSkill":
            case "SkillActive":
                type = "ActiveSkillStatTarget";
                break;
            case "PassiveSkill":
            case "SkillPassive":
                type = "PassiveSkillStatTarget";
                break;
            case "Pet":
                type = "PetStatTarget";
                break;
            case "Mount":
                type = "MountStatTarget";
                break;
            case "Egg":
                type = "EggStatTarget";
                break;
            case "Currency":
                type = "OfflineCurrencyStatTarget";
                break;
            case "Timer":
                type = "OfflineTimerStatTarget";
                break;
            case "Dungeon":
                type = "DungeonStatTarget";
                break;
        }
        return {
            $type: type,
            ItemType: itemTypeVal,
            DungeonType: dungeonTypeVal,
            CurrencyType: currencyTypeVal,
        };
    }
    if (statNode.LegacyTarget) {
        return {
            $type: statNode.LegacyTarget.$type,
            ItemType: statNode.LegacyTarget.ItemType,
            DungeonType: statNode.LegacyTarget.DungeonType,
            CurrencyType: statNode.LegacyTarget.CurrencyType,
        };
    }
    return {};
}

},"data/assetVersions.json":function(module,exports,require){
module.exports={
  "texture": [
    "2026_04_02",
    "2026_05_06_11_12",
    "2026_05_08_11_17",
    "2026_05_08_11_30",
    "2026_05_12_12_51",
    "2026_05_15_20_01",
    "2026_05_21_13_52",
    "2026_05_21_16_30",
    "2026_05_23_14_08",
    "2026_07_03_12_39",
    "2026_07_14_17_28",
    "2026_07_15_12_09",
    "2026_08_21_00_29",
    "2026_08_26_08_49",
    "2026_09_02_09_08",
    "2026_09_08_08_08",
    "2026_10_08_09_03",
    "2026_10_27_09_45",
    "2026_11_16_09_55"
  ],
  "emblem": [
    "2026_04_02",
    "2026_05_06_11_12",
    "2026_05_08_11_17",
    "2026_05_08_11_30",
    "2026_05_12_12_51",
    "2026_05_15_20_01",
    "2026_05_21_13_52",
    "2026_05_21_16_30",
    "2026_05_23_14_08",
    "2026_07_03_12_39",
    "2026_07_14_17_28",
    "2026_07_15_12_09",
    "2026_08_21_00_29",
    "2026_08_26_08_49",
    "2026_09_02_09_08",
    "2026_09_08_08_08",
    "2026_10_08_09_03",
    "2026_10_27_09_45",
    "2026_11_16_09_55"
  ],
  "battleVisuals": [
    "2026_10_08_09_03",
    "2026_10_27_09_45",
    "2026_11_16_09_55"
  ],
  "skinIcons": [
    "2026_10_27_09_45",
    "2026_11_16_09_55"
  ]
}

},"utils/skinArchive.js":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OPEN_SKIN_ARCHIVE_EVENT = exports.newSkinId = exports.isGoodSkin = exports.SKIN_TYPE_TO_SLOT = exports.SLOT_TO_SKIN_TYPE = void 0;
exports.skinRow = skinRow;
exports.skinTypes = skinTypes;
exports.skinLevelExperience = skinLevelExperience;
exports.skinStatIncreasePerLevel = skinStatIncreasePerLevel;
exports.skinMaxLevel = skinMaxLevel;
exports.skinTotalLevelXp = skinTotalLevelXp;
exports.skinLevelFromTotalXp = skinLevelFromTotalXp;
exports.resolvedSkinStats = resolvedSkinStats;
exports.activeSetTiers = activeSetTiers;
exports.setPieceCount = setPieceCount;
exports.setDisplayName = setDisplayName;
exports.skinDisplayName = skinDisplayName;
exports.skinContentKey = skinContentKey;
exports.equippedFromSaved = equippedFromSaved;
exports.findSavedSkin = findSavedSkin;
exports.withSkin = withSkin;
exports.archivedSkin = archivedSkin;
exports.withArchivedSkins = withArchivedSkins;
exports.linkInlineSkins = linkInlineSkins;
exports.syncLinkedSkins = syncLinkedSkins;
/** Profile item slot -> SkinsLibrary SkinId.Type. Only these slots carry skins in the game. */
exports.SLOT_TO_SKIN_TYPE = { Weapon: 'Weapon', Helmet: 'Helmet', Body: 'Armour' };
/** SkinsLibrary SkinId.Type -> profile item slot. */
exports.SKIN_TYPE_TO_SLOT = { Weapon: 'Weapon', Helmet: 'Helmet', Armour: 'Body' };
/** The SkinsLibrary row of a skin, or undefined. */
function skinRow(skinsLibrary, type, idx) {
    if (!skinsLibrary || !type)
        return undefined;
    const direct = skinsLibrary[`{'Type': '${type}', 'Idx': ${idx}}`];
    if (direct)
        return direct;
    return Object.values(skinsLibrary).find(s => s?.SkinId?.Type === type && s?.SkinId?.Idx === idx);
}
/** Skin types in the config (SkinsLibrary SkinId.Type): the slot-mapped ones first, in slot order. */
function skinTypes(skinsLibrary) {
    const found = new Set();
    for (const s of Object.values(skinsLibrary || {}))
        if (s?.SkinId?.Type)
            found.add(s.SkinId.Type);
    const known = Object.keys(exports.SKIN_TYPE_TO_SLOT).filter(t => found.has(t));
    return [...known, ...[...found].filter(t => !known.includes(t))];
}
// ---------------------------------------------------------------------------------------------
// Levels (build 2026_10_08_09_03, SkinUpgradeLibrary)
// ---------------------------------------------------------------------------------------------
/**
 * IsGoodSkin (0x77B5D0C) is `SkinId.Idx < 100`: a good skin reads the Good* arrays and increment
 * of SkinUpgradeLibrary, every other skin the Bad* ones. This threshold is code, not config.
 */
const isGoodSkin = (idx) => idx < 100;
exports.isGoodSkin = isGoodSkin;
/** The SkinUpgradeLibrary row of a skin type ("Weapon" / "Helmet" / "Armour"). */
const upgradeRow = (skinUpgradeLibrary, type) => (type ? skinUpgradeLibrary?.[type] : undefined);
/** Good/BadSkinsLevelExperience of the skin, or null when the config is not loaded. */
function skinLevelExperience(skinUpgradeLibrary, type, idx) {
    const row = upgradeRow(skinUpgradeLibrary, type);
    const arr = row?.[(0, exports.isGoodSkin)(idx) ? 'GoodSkinsLevelExperience' : 'BadSkinsLevelExperience'];
    return Array.isArray(arr) ? arr : null;
}
/** Stat increase per level (Good/BadSkinStatIncreasePerLevel), or null when the config is not loaded. */
function skinStatIncreasePerLevel(skinUpgradeLibrary, type, idx) {
    const row = upgradeRow(skinUpgradeLibrary, type);
    const v = row?.[(0, exports.isGoodSkin)(idx) ? 'GoodSkinStatIncreasePerLevel' : 'BadSkinStatIncreasePerLevel'];
    return typeof v === 'number' ? v : null;
}
/** GetMaxLevel (0x77B6460): the experience array length - 1 (levels start at 0, CreateSkin 0x77B57B4). */
function skinMaxLevel(skinUpgradeLibrary, type, idx) {
    const arr = skinLevelExperience(skinUpgradeLibrary, type, idx);
    return arr ? Math.max(0, arr.length - 1) : 0;
}
/** GetSkinTotalLevelXp (0x77B5C28): sum(arr[0..level]), both ends included. */
function skinTotalLevelXp(arr, level) {
    let t = 0;
    for (let i = 0; i <= level && i < arr.length; i++)
        t += arr[i];
    return t;
}
/**
 * CalculateLevelAndXp (0x77B5D28): walk the array while the remaining xp covers arr[i]; level = the
 * last i covered, the rest stays as experience (not clamped at the max level).
 */
function skinLevelFromTotalXp(arr, totalXp) {
    let level = 0, xp = totalXp;
    for (let i = 0; i < arr.length; i++) {
        if (xp - arr[i] < 0)
            break;
        level = i;
        xp -= arr[i];
    }
    return { level, xp };
}
/**
 * GetResolvedStatContributionsForLevel (0x77B5FF4): every rolled stat + increase * Level
 * (mul 0x77B61C8, add 0x77B61D8), additive and unrounded, with the skin's own Level (not Level - 1).
 * Without SkinUpgradeLibrary the rolled values are returned unchanged.
 */
function resolvedSkinStats(skin, skinUpgradeLibrary, fallbackType) {
    const level = skin.level || 0;
    const inc = level > 0 ? skinStatIncreasePerLevel(skinUpgradeLibrary, skin.type || fallbackType, skin.idx) : 0;
    const out = {};
    for (const [k, v] of Object.entries(skin.stats || {}))
        out[k] = (Number(v) || 0) + (inc || 0) * level;
    return out;
}
/** Profile item slot -> SkinsLibrary type for the lookups of worn skins (the slot fallback). */
const SLOT_FALLBACK_TYPE = { Weapon: 'Weapon', Helmet: 'Helmet', Body: 'Armour' };
/**
 * The set bonus tiers the equipped skins complete. Only EQUIPPED skins count (set pieces change
 * only in SkinEquipAction 0x78595A0, SkinUnequipAction 0x785A8A8, SkinMergeAction; visibility never
 * touches them), one piece per equipped skin with a BaseSetId. Every tier with RequiredPieces <=
 * pieces adds (GetResolvedActiveSetBonusTiers 0x7853CB8 skips only the tiers it does not reach).
 * StatsLevelIncrement multiplies SetId.Level, which PlayerSkinModel.GetSetId (0x78548EC) always
 * builds as 0 for a skin, so the bonus never depends on skin levels.
 */
function activeSetTiers(items, skinsLibrary, setsLibrary) {
    if (!skinsLibrary || !setsLibrary)
        return [];
    const counts = {};
    for (const [slot, item] of Object.entries(items || {})) {
        if (!item?.skin)
            continue;
        const row = skinRow(skinsLibrary, item.skin.type || SLOT_FALLBACK_TYPE[slot] || slot, item.skin.idx);
        const setId = row?.BaseSetId;
        if (setId)
            counts[setId] = (counts[setId] || 0) + 1;
    }
    const out = [];
    for (const [setId, pieces] of Object.entries(counts)) {
        for (const tier of setsLibrary[setId]?.BonusTiers || []) {
            if (pieces < tier.RequiredPieces)
                continue;
            const stats = {};
            for (const st of tier.BonusStats?.Stats || []) {
                const t = st.StatNode?.UniqueStat?.StatType;
                if (t)
                    stats[t] = (stats[t] || 0) + (st.Value || 0);
            }
            out.push({ setId, pieces, requiredPieces: tier.RequiredPieces, stats });
        }
    }
    return out;
}
/** Pieces of a set in SkinsLibrary (for "2/3"-style labels). */
function setPieceCount(skinsLibrary, setId) {
    return Object.values(skinsLibrary || {}).filter(s => s?.BaseSetId === setId).length;
}
/** "DarkPlanetWarriorSet" -> "Dark Planet Warrior". */
function setDisplayName(setId) {
    if (!setId)
        return '';
    return setId.replace(/Set$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
}
/** A display name for a skin: its set name + type, else "Type #idx". */
function skinDisplayName(skinsLibrary, type, idx) {
    const row = skinRow(skinsLibrary, type, idx);
    const set = setDisplayName(row?.BaseSetId);
    return set ? `${set} ${type}` : `${type} #${idx}`;
}
const newSkinId = () => `skin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
exports.newSkinId = newSkinId;
/** Content key of a worn/saved skin (type, idx, stats, level): what "the same skin" means. */
function skinContentKey(s) {
    if (!s)
        return 'none';
    const stats = Object.keys(s.stats || {}).sort().map(k => `${k}=${s.stats[k]}`).join(',');
    return `${s.type ?? '?'}|${s.idx}|${stats}|${s.level ?? 0}`;
}
/** The equipped form of an archive skin. */
function equippedFromSaved(s) {
    return { idx: s.idx, type: s.type, stats: { ...s.stats }, level: s.level, savedId: s.id };
}
/** The archive entry matching an equipped skin: by savedId, else by content. */
function findSavedSkin(saved, skin, slotType) {
    if (!saved || !skin)
        return undefined;
    const type = skin.type || slotType;
    if (skin.savedId) {
        const byId = saved.find(s => s.id === skin.savedId);
        if (byId)
            return byId;
    }
    const key = skinContentKey({ ...skin, type });
    return saved.find(s => skinContentKey(s) === key);
}
/** Puts a skin on an item (or removes it with null), keeping everything else of the item. */
function withSkin(item, skin) {
    if (!item)
        return item;
    const next = { ...item };
    if (skin)
        next.skin = skin;
    else
        delete next.skin;
    return next;
}
/**
 * The skin as the archive has it now: an item skin linked by savedId takes the archive entry's
 * idx, stats and level, so archive edits and level-ups reach every build that wears it (the
 * profile, saved item presets, both Compare Build sides). Unlinked skins are returned unchanged.
 */
function archivedSkin(skin, saved) {
    if (!skin?.savedId || !saved)
        return skin;
    const s = saved.find(x => x.id === skin.savedId);
    return s ? equippedFromSaved(s) : skin;
}
/** The profile with every linked item skin read from the archive (no copy when nothing changes). */
function withArchivedSkins(p) {
    const saved = p.skins?.saved;
    if (!saved?.length || !p.items)
        return p;
    let changed = false;
    const items = { ...p.items };
    for (const slot of Object.keys(items)) {
        const item = items[slot];
        if (!item?.skin?.savedId)
            continue;
        const skin = archivedSkin(item.skin, saved);
        if (skin === item.skin || skinContentKey(skin) === skinContentKey(item.skin))
            continue;
        items[slot] = { ...item, skin };
        changed = true;
    }
    return changed ? { ...p, items } : p;
}
/**
 * Migration: every item skin that is not linked to the archive (profiles from before the archive,
 * AutoSync reads) gets an archive entry (an existing one with the same type, idx, stats and level,
 * else a new one) and a savedId pointing at it. Covers the equipped items and the item presets.
 * Returns null when nothing had to change.
 */
function linkInlineSkins(p) {
    const saved = [...(p.skins?.saved || [])];
    const ids = new Set(saved.map(s => s.id));
    let changed = false;
    const link = (slot, item) => {
        if (!item?.skin)
            return item;
        const type = item.skin.type || exports.SLOT_TO_SKIN_TYPE[slot];
        if (!type || exports.SKIN_TYPE_TO_SLOT[type] !== slot)
            return item;
        if (item.skin.savedId && ids.has(item.skin.savedId))
            return item;
        const key = skinContentKey({ ...item.skin, type });
        let match = saved.find(s => skinContentKey(s) === key);
        if (!match) {
            match = { id: (0, exports.newSkinId)(), type, idx: item.skin.idx, stats: { ...(item.skin.stats || {}) }, level: item.skin.level || 0 };
            saved.push(match);
            ids.add(match.id);
        }
        changed = true;
        return { ...item, skin: { ...item.skin, type, savedId: match.id } };
    };
    const items = { ...p.items };
    for (const slot of Object.keys(items))
        items[slot] = link(slot, items[slot]);
    let savedItems = p.savedItems;
    if (savedItems) {
        savedItems = { ...savedItems };
        for (const slot of Object.keys(savedItems)) {
            savedItems[slot] = (savedItems[slot] || []).map(it => link(slot, it));
        }
    }
    if (!changed)
        return null;
    return { ...p, items, savedItems, skins: { ...(p.skins || {}), saved } };
}
/**
 * After an archive edit: refresh the copy on every linked item (equipped and presets) so the
 * item cards, the battle view and old readers see the new idx, stats and level; a deleted entry
 * (absent from `saved`) leaves the skin on the item, unlinked.
 */
function syncLinkedSkins(p, saved) {
    const byId = new Map(saved.map(s => [s.id, s]));
    const refresh = (item) => {
        const id = item?.skin?.savedId;
        if (!item || !id)
            return item;
        const s = byId.get(id);
        if (!s) {
            const { savedId: _drop, ...rest } = item.skin;
            return { ...item, skin: rest };
        }
        return { ...item, skin: equippedFromSaved(s) };
    };
    const items = { ...p.items };
    for (const slot of Object.keys(items))
        items[slot] = refresh(items[slot]);
    const savedItems = {};
    for (const [slot, list] of Object.entries(p.savedItems || {}))
        savedItems[slot] = (list || []).map(it => refresh(it));
    return { items, savedItems };
}
/** Window event that scrolls to the skin archive panel (detail: { type?: string; create?: boolean }). */
exports.OPEN_SKIN_ARCHIVE_EVENT = 'fm:open-skin-archive';

},"types/statAttribution.js":function(module,exports,require){
"use strict";
/**
 * Stat Attribution
 * Per-source contribution records produced by StatEngine when attribution tracking is enabled.
 *
 * Pure types + a small pure helper: this module must stay free of engine imports so the UI
 * can consume attribution without pulling in the calculation code.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOTAL_POWER_KEY = exports.TOTAL_HEALTH_KEY = exports.TOTAL_DAMAGE_KEY = void 0;
exports.isTotalKey = isTotalKey;
exports.canonicalStatKey = canonicalStatKey;
/** Synthetic keys for the non-additive totals (contribution view rather than sum view). */
exports.TOTAL_DAMAGE_KEY = '__TotalDamage';
exports.TOTAL_HEALTH_KEY = '__TotalHealth';
exports.TOTAL_POWER_KEY = '__TotalPower';
function isTotalKey(statKey) {
    return statKey.startsWith('__');
}
/**
 * Fold stat id aliases onto the canonical PascalCase vocabulary used by statNames.ts.
 * Applied at write time so the UI only ever looks up one key per stat.
 */
const STAT_KEY_ALIASES = {
    CriticalDamage: 'CriticalMulti',
    TimerSpeed: 'SkillCooldownMulti',
};
function canonicalStatKey(statId) {
    return STAT_KEY_ALIASES[statId] || statId;
}

}};
const modules={};function load(name){if(!modules[name]){const m=modules[name]={exports:{}};factories[name](m,m.exports,load)}return modules[name].exports}
