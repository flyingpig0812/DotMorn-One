// Fictional data for the bilingual documentation. These PNGs are local note attachments.
import { Resvg } from '@resvg/resvg-js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function layoutExample(root, t) {
  const assets = path.join(root, 'Assets');
  await mkdir(assets);
  const svg = (body) => {
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="520" viewBox="0 0 600 260">' +
      '<rect width="600" height="260" fill="#f6f7fc" rx="16"/>' +
      '<g font-family="Segoe UI,Microsoft YaHei,Arial" font-size="22" fill="#283454">' +
      body +
      '</g></svg>';
    return new Resvg(src, { font: { defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' } }).render().asPng();
  };
  const chart =
    '<text x="28" y="43" font-weight="bold">' +
    t('周末到场人数', 'Weekend attendance') +
    '</text>' +
    [72, 94, 128, 166, 146, 192]
      .map((value, i) => {
        const x = 33 + i * 92;
        const h = value * 0.66;
        return (
          '<rect rx="7" x="' +
          x +
          '" y="' +
          (208 - h) +
          '" width="65" height="' +
          h +
          '" fill="' +
          (i === 5 ? '#6654d9' : '#bbb4f2') +
          '"/>' +
          '<text x="' +
          (x + 33) +
          '" y="' +
          (199 - h) +
          '" text-anchor="middle">' +
          value +
          '</text>' +
          '<text x="' +
          (x + 33) +
          '" y="241" fill="#606a88" text-anchor="middle" font-size="19">W' +
          (i + 1) +
          '</text>'
        );
      })
      .join('');
  const table = [
    [t('区域', 'Area'), t('座位', 'Seats'), t('开放时间', 'Hours')],
    [t('阅读区', 'Reading room'), '48', '09:00 – 18:00'],
    [t('交流区', 'Author stage'), '120', '10:00 – 17:00'],
    [t('绘本区', 'Kids’ corner'), '24', '09:30 – 16:30'],
  ]
    .map((row, i) => {
      const pos = 39 + i * 65;
      const bg = ['#dfeeea', '#f6faf9', '#eaf4f1', '#f6faf9'][i];
      return (
        '<rect width="600" height="65" y="' +
        i * 65 +
        '" fill="' +
        bg +
        '"/>' +
        row
          .map(
            (label, j) =>
              '<text x="' +
              [28, 265, 389][j] +
              '" y="' +
              pos +
              '" font-weight="' +
              (i ? 'normal' : 'bold') +
              '">' +
              label +
              '</text>',
          )
          .join('')
      );
    })
    .join('');
  await writeFile(path.join(assets, 'visits.png'), svg(chart));
  await writeFile(path.join(assets, 'seats.png'), svg(table));
  const title = t('春日书展', 'Spring book fair');
  const source =
    [
      '# ' + t('春日书展 · 筹备纪要', 'Spring book fair · Planning notes'),
      '- **' + t('现场安排', 'Venue plan') + '**',
      '    - **' + t('周末客流', 'Weekend visitors') + '**',
      '        - ' +
        t(
          '过去六周，到场人数从 72 人增加到 192 人。周末增开东侧入口，减少读者排队等候的时间。',
          'Attendance grew from 72 to 192 over six weeks. Open the east entrance on weekends to shorten the queue.',
        ),
      '        - ' +
        t(
          '作者见面会开始前半小时开放入场。入口处放置活动手册，并安排两名志愿者引导读者入座。',
          'Admit readers 30 minutes before each talk. Put programs at the entrance and ask two volunteers to help people find seats.',
        ),
      '![Visits](Assets/visits.png "' + t('最近六周的到场记录', 'Attendance over six weekends') + '")',
      '    - **' + t('座位与开放时间', 'Seating and opening hours') + '**',
      '        - ' +
        t(
          '交流区靠近主入口，分两侧入场。作者见面会结束后，工作人员从后排开始引导读者离场。',
          'Use both aisles at the author stage. After the reading, guide visitors out from the back row first.',
        ),
      '        - ' +
        t(
          '阅读区设在靠近庭院的一侧，绘本区保留亲子座位。闭馆前半小时开始整理书架。',
          'Place the reading room near the courtyard. Keep family seats together and tidy the shelves 30 minutes before closing.',
        ),
      '![Seats](Assets/seats.png "' + t('展区座位与时间表', 'Seating by area') + '")',
      '    - **' +
        t('下一步', 'Next step') +
        '** ' +
        t('周五上午和志愿者一起走一遍入场路线。', 'Walk the route with volunteers on Friday morning.'),
    ].join('\r\n\r\n') + '\r\n';
  await writeFile(path.join(root, title + '.md'), source);
}

// The fixtures fit in one viewport. Check line boxes after the image dimensions settle.
export async function checkGutters(p) {
  const drift = await p
    .locator('.primary-group .cm-editor')
    .first()
    .evaluate(async (editor) => {
      // Check consecutive frames to catch a feedback loop between scrollbars and image width.
      const mismatches = [];
      for (let frame = 0; frame < 6; frame++) {
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        const lines = editor.querySelectorAll('.cm-content .cm-line');
        let count = 0;
        for (const el of editor.querySelectorAll('.cm-lineNumbers .cm-gutterElement')) {
          const number = Number(el.textContent);
          if (!number || getComputedStyle(el).visibility === 'hidden') continue;
          count++;
          const row = lines[number - 1];
          if (!row || Math.abs(row.getBoundingClientRect().top - el.getBoundingClientRect().top) > 2) {
            mismatches.push([number, row?.getBoundingClientRect().top, el.getBoundingClientRect().top]);
          }
        }
        if (count < 5) throw Error('Missing line numbers in layout test');
        if (mismatches.length) break;
      }
      return mismatches;
    });
  if (drift.length) throw Error('Line numbers out of sync: ' + JSON.stringify(drift));
}
