const fs = require('fs');

let app = fs.readFileSync('app.js', 'utf8');

// 1. Прокидываем before/after в decideVerdict
app = app.replace(
  'function decideVerdict({ summary, direct, mode }) {',
  'function decideVerdict({ summary, direct, mode, before, after }) {'
);
app = app.replace(
  'decideVerdict({ summary, direct, mode })',
  'decideVerdict({ summary, direct, mode, before, after })'
);
app = app.replace(
  'decideVerdict({ summary, direct: !!cont.direct, mode })',
  'decideVerdict({ summary, direct: !!cont.direct, mode, before, after })'
);

// 2. Добавляем защиту от ложного "Надеть" на 0% -> 0% этапах
const anchor = 'const pureZeroChip = primaryFight.useProg && primaryFight.winsB === 0;';
const guard = `${anchor}
        const dpsDrop = before && after && after.realTotalDps < before.realTotalDps * 0.995;
        if (!breakthrough && pureZeroChip && (dungeons.down || dpsDrop)) {
          if (dungeons.down && dpsDrop) {
            return {
              status: 'sell', title: 'Продать',
              reason: \`На «\${primaryFight.label}» всё равно 0% побед (сдвиг только по HP врагов \${campDeltaStr}), при этом падают DPS и данжи (\${dungDeltaStr}\${worstNote}).\`
            };
          }
          return {
            status: 'warn', suggestAutoStages: false, title: 'Спорно (0% → 0%)',
            reason: \`На «\${primaryFight.label}» сдвиг только по HP врагов (\${campDeltaStr}, побед всё ещё 0%), но проседает \${dungeons.down ? 'фарм данжей (' + dungDeltaStr + ')' : 'общий DPS'}. Надевай, только если уверен.\`
          };
        }`;

if (!app.includes(anchor)) {
  console.error('Якорь pureZeroChip не найден в app.js');
  process.exit(1);
}
if (!app.includes('Спорно (0% → 0%)')) {
  app = app.replace(anchor, guard);
}

app = app.replace(/v4\.4\.\d+/g, 'v4.4.6');
fs.writeFileSync('app.js', app, 'utf8');

for (const f of ['index.html', 'sw.js']) {
  const txt = fs.readFileSync(f, 'utf8').replace(/v4\.4\.\d+/g, 'v4.4.6');
  fs.writeFileSync(f, txt, 'utf8');
}
console.log('OK: пропатчено до v4.4.6');
