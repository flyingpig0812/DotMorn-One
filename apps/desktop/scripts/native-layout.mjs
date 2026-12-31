// Run with node apps/desktop/scripts/native-layout.mjs <path-to-application>.
// All source, images and settings live in the native harness's disposable vault.
import { checkGutters } from './docs/layout.mjs';
import { native } from './native-harness.mjs';
import { Resvg } from '@resvg/resvg-js';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

const file = 'Layout.md';
const zh = [
  '# 设计纪要 · 春日书展',
  '- **展区规划**',
  '    - **读者交流区**',
  '        - 每周六下午举办作者见面会，预留半小时供读者提问。入口处领取当日活动手册。',
  '        - 分享区设置两排座椅，靠窗放置展桌，保留通往主展厅的走道。',
  '![平面示意](plan.png "交流区与阅读区")',
  '    - **阅读区**',
  '        - 靠近庭院的区域安排安静阅读，儿童座椅和绘本统一放在入口处。',
  '        - 每日闭馆前收集读者推荐，次日在展架上更新书目。',
  '![书架](shelf.png)',
  '    - **其他安排** 由工作人员轮班。',
  '- **开放时间**',
  '![全景](wide.png)',
];
const en = [
  '# Design notes · Spring book fair',
  '- **Exhibition plan**',
  '    - **Meet the authors**',
  '        - Host a reading every Saturday afternoon and leave thirty minutes for questions. Pick up the program at the entrance.',
  '        - Arrange two rows of seating by the windows. Keep a clear path to the main exhibition hall.',
  '![Plan](plan.png "Conversation and reading spaces")',
  '    - **Reading room**',
  '        - Reserve the courtyard side for quiet reading. Keep picture books and children’s seats near the entrance.',
  '        - Collect reader recommendations at closing time and update the shelves the next morning.',
  '![Bookshelves](shelf.png)',
  '    - **Staffing** Volunteers take shifts.',
  '- **Opening hours**',
  '![Overview](wide.png)',
];
function graphic(w, h, color) {
  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 650 320" preserveAspectRatio="none">' +
    '<rect width="650" height="320" rx="18" fill="' +
    color +
    '"/>' +
    '<rect x="32" y="30" width="266" height="258" rx="20" fill="#fff" fill-opacity=".8"/>' +
    '<rect x="355" y="51" width="230" height="214" rx="12" stroke="#fff" stroke-width="6" fill="none"/>' +
    Array.from(
      { length: 12 },
      (_, i) =>
        '<rect rx="6" x="' +
        (53 + (i % 4) * 58) +
        '" y="' +
        (58 + Math.floor(i / 4) * 78) +
        '" height="42" width="48" fill="' +
        color +
        '"/>',
    ).join('') +
    '<circle cx="472" cy="160" r="66" fill="#ffffff" fill-opacity=".76"/>' +
    '<circle cx="472" cy="160" r="39" fill="' +
    color +
    '"/></svg>';
  return new Resvg(source).render().asPng();
}

for (const locale of (process.env.LAYOUT_LOCALES ?? 'zh-CN,en-US,zh-TW').split(',')) {
  process.env.DOTMORN_TEST_LOCALE = locale === 'zh-TW' ? 'zh-HK' : locale;
  const parts = locale === 'en-US' ? en : zh;
  const source = parts.join('\r\n\r\n') + '\r\n';
  const legacy = source.replace(parts[5], parts[5] + '<!-- mynode-width=0 align=right -->');
  const longNote = 'Intro\n\n'.repeat(16) + legacy + 'End\r\n'.repeat(170);
  await native(
    async ({ p, root }) => {
      assert.equal(await p.locator('html').getAttribute('lang'), locale);
      const cdp = await p.context().newCDPSession(p);
      const resize = async (width, height = 1000, scale = 1) => {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: scale,
          mobile: false,
        });
        await p.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
            ),
        );
      };
      await resize(1740);
      await p.locator('[data-item="' + file + '"]').click();
      const group = p.locator('.primary-group');
      const content = group.locator('.cm-content').first();
      const modes = group.locator('.note-actions .segmented button');
      const read = () => readFile(path.join(root, file), 'utf8');
      const capture = async (id) => {
        if (process.env.DOTMORN_LAYOUT_SHOTS)
          await p.screenshot({
            scale: 'css',
            path: path.resolve(process.env.DOTMORN_LAYOUT_SHOTS, locale + '-' + id + '.png'),
          });
      };
      const check = async (sel, stack = false, side = 'right') => {
        const pairs = group.locator(sel);
        await pairs.first().locator('.dt-picture img').first().waitFor();
        const count = await pairs.count();
        assert.ok(count > 0);
        for (let index = 0; index < count; index++) {
          const pair = pairs.nth(index);
          const direction = index === 0 ? side : 'right';
          await pair.locator('.dt-picture img').first().waitFor();
          await pair
            .locator('.dt-picture img')
            .first()
            .evaluate((img) => img.decode());
          await p.evaluate(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
              ),
          );
          const geometry = await p.waitForFunction(
            ({ sel, index }) => {
              const el = document.querySelectorAll('.primary-group ' + sel)[index];
              const photo = el?.querySelector('.dt-picture img');
              if (!photo?.naturalWidth || !el.querySelector('.dt-md-item,li,p')) return false;
              const img = photo.getBoundingClientRect();
              const wr = el.getBoundingClientRect();
              const txt = el.querySelector('.dt-md-item,li,p').getBoundingClientRect();
              const t = el.querySelector('.dt-md-item,li,p');
              const r = document.createRange();
              r.selectNodeContents(t);
              const block = r.getBoundingClientRect();
              return {
                left: img.left,
                right: img.right,
                width: img.width,
                top: img.top,
                bottom: img.bottom,
                textTop: txt.top,
                textStart: block.left,
                textEnd: block.right,
                textBottom: txt.bottom,
                parentStart: wr.left,
                parentEnd: wr.right,
                parentBottom: wr.bottom,
              };
            },
            { sel, index },
          );
          const dims = await geometry.jsonValue();
          await geometry.dispose();
          console.log(sel, stack ? 'stack' : side, JSON.stringify(dims));
          assert.ok(dims.width > 30 && dims.left >= dims.parentStart - 2 && dims.right <= dims.parentEnd + 2);
          if (stack) assert.ok(dims.top >= dims.textBottom - 1);
          else if (direction === 'right')
            assert.ok(dims.textEnd <= dims.left + 1 && dims.top < dims.textBottom);
          else assert.ok(dims.textStart >= dims.right - 1 && dims.top < dims.textBottom);
          if (!stack) assert.ok(Math.abs(dims.top - dims.textTop) <= 4, JSON.stringify(dims));
          assert.ok(dims.parentBottom + 3 >= dims.bottom);
        }
      };
      await p.locator('[data-item="Legacy.md"]').click();
      const verifyLegacy = async () => {
        await group.locator('.dt-live-pair').nth(1).locator('.dt-picture img').waitFor();
        assert.equal(await group.locator('.dt-live-pair').count(), 2);
        await check('.dt-live-pair');
      };
      await verifyLegacy();
      await group.locator('.dt-live-pair .cm-line').nth(3).click();
      await verifyLegacy();
      const scroll = group.locator('.cm-scroller').first();
      await scroll.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await p.waitForTimeout(250);
      await scroll.evaluate((el) => {
        el.scrollTop = 450;
      });
      await verifyLegacy();
      assert.equal(await readFile(path.join(root, 'Legacy.md'), 'utf8'), longNote);
      const oldFigure = group.locator('.dt-live-pair .dt-picture').first();
      await oldFigure.hover();
      const corner = await oldFigure.locator('.image-grip').boundingBox();
      await p.mouse.move(corner.x + 10, corner.y + 12);
      await p.mouse.down();
      await p.mouse.move(corner.x - 40, corner.y + 12, { steps: 5 });
      await p.mouse.up();
      await verifyLegacy();
      assert.ok((await oldFigure.locator('img').evaluate((img) => img.width)) < 330);
      await content.focus();
      await p.keyboard.press('Control+z');
      await verifyLegacy();
      await resize(2170, 1250, 1.5);
      await verifyLegacy();
      await modes.nth(3).click();
      await group.locator('.dt-picture-pair').nth(1).locator('.dt-picture img').waitFor();
      await check('.dt-picture-pair');
      await modes.nth(0).click();
      await resize(1740);
      await verifyLegacy();
      assert.equal(await readFile(path.join(root, 'Legacy.md'), 'utf8'), longNote);
      await p.locator('[data-item="' + file + '"]').click();
      await content.waitFor();
      await group.locator('.cm-live-image img').first().waitFor();
      await check('.dt-live-pair');
      await group.locator('.cm-live-image[data-panorama] img').evaluate((img) => img.decode());
      await p.evaluate(() => document.fonts.ready.then(() => undefined));
      // A tab restored after a DPI change needs a CM measure cycle after the last decode.
      await p.evaluate(async () => {
        for (let frame = 0; frame < 6; frame++) await new Promise(requestAnimationFrame);
      });
      await capture('live');
      await p.waitForFunction(() => {
        const rows = document.querySelectorAll('.primary-group .cm-content .cm-line');
        return Array.from(document.querySelectorAll('.primary-group .cm-lineNumbers .cm-gutterElement')).every((el) => {
          const row = rows[Number(el.textContent) - 1];
          return !row || Math.abs(row.getBoundingClientRect().top - el.getBoundingClientRect().top) <= 2;
        });
      });
      await checkGutters(p);
      // A short note must still accept clicks below its last line after image measurement.
      await resize(1780, 1520);
      await content.locator('.cm-line').first().click();
      const pane = await scroll.boundingBox();
      await p.mouse.click(pane.x + pane.width / 2, pane.y + pane.height - 16);
      await p.waitForFunction(() => {
        const editor = document.querySelector('.primary-group .cm-content');
        const rows = editor?.querySelectorAll('.cm-line');
        return document.activeElement === editor && rows?.[rows.length - 1]?.contains(getSelection()?.anchorNode);
      });
      await resize(1740);
      assert.equal(await group.locator('.dt-live-pair').count(), 2);
      const panorama = group.locator('.cm-live-image[data-panorama] img');
      await panorama.waitFor({ state: 'attached' });
      assert.ok(
        await panorama.evaluate(
          (el) =>
            el.getBoundingClientRect().width > 640 &&
            Math.abs(el.clientWidth / el.clientHeight - el.naturalWidth / el.naturalHeight) < 0.08,
        ),
      );
      assert.equal(await group.locator('.cm-live-code-block').count(), 0);
      assert.ok((await group.locator('.cm-live-symbol').allTextContents()).includes('▪'));
      assert.equal(await read(), source);
      await modes.nth(3).click();
      await group.locator('.preview img').first().waitFor();
      await capture('reader');
      await check('.dt-picture-pair');
      assert.equal(await group.locator('.dt-picture-pair').count(), 2);
      assert.equal(await group.locator('.preview pre').count(), 0);
      assert.equal(
        await group.locator('.preview .dt-picture-caption').first().textContent(),
        locale === 'en-US' ? 'Conversation and reading spaces' : '交流区与阅读区',
      );
      await resize(840);
      await check('.dt-picture-pair', true);
      await modes.nth(0).click();
      await check('.dt-live-pair', true);
      await capture('narrow');
      await resize(1740);
      await check('.dt-live-pair');
      assert.equal(await read(), source);
      await modes.nth(1).click();
      assert.equal(await group.locator('.dt-live-pair').count(), 0);
      assert.ok((await content.innerText()).includes(parts[5]));
      await modes.nth(2).click();
      await check('.dt-picture-pair', true);
      assert.equal(await group.locator('.preview pre').count(), 0);
      await modes.nth(0).click();
      await check('.dt-live-pair');
      assert.equal(await read(), source);
      const saveAs = async (expected) => {
        if (await group.locator('.note-save').isEnabled()) await group.locator('.note-save').click();
        for (let n = 0; n < 60 && (await read()) !== expected; n++) await p.waitForTimeout(80);
        assert.equal(await read(), expected);
        await group.locator('.note-label .dirty-dot').waitFor({ state: 'hidden' });
      };
      const undo = async () => {
        await content.focus();
        await p.keyboard.press('Control+z');
        await saveAs(source);
      };
      const review = p.locator('dialog.dt-layout-review');
      const showRepair = async () => {
        await group.locator('.note-more').click();
        await p.locator('[data-layout-repair]').click();
        await review.waitFor();
      };
      await showRepair();
      assert.deepEqual(await review.locator('ins').allTextContents(), ['······', '······']);
      await capture('diff');
      await review.locator('button:not(.primary)').click();
      assert.equal(await read(), source);
      await showRepair();
      await review.locator('.primary').click();
      const fixed = source.replace(parts[5], '      ' + parts[5]).replace(parts[9], '      ' + parts[9]);
      await saveAs(fixed);
      await showRepair();
      assert.equal(await review.locator('ins').count(), 0);
      await review.locator('button:not(.primary)').click();
      await undo();
      await check('.dt-live-pair');
      await group.locator('.dt-live-pair .cm-line').nth(2).click();
      await p.keyboard.press('End');
      await p.keyboard.insertText('Edit');
      await p.keyboard.press('Backspace');
      await p.keyboard.press('Control+Home');
      await check('.dt-live-pair');
      await p.keyboard.press('Control+z');
      await p.keyboard.press('Control+z');
      await saveAs(source);
      await p.keyboard.press('Control+Home');
      console.log('PASS CRLF repair / cancel / idempotence / undo');
      await check('.dt-live-pair');
      const first = group.locator('.dt-live-pair .dt-picture').first();
      await first.locator('img').click();
      await p.locator('dialog.inspect-image').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('dialog.inspect-image').waitFor({ state: 'hidden' });
      const photo = p.locator('dialog.dt-layout-photo');
      const edit = async () => {
        await first.hover();
        await first.locator('.dt-picture-edit').click();
        await photo.waitFor();
      };
      await edit();
      await photo.locator('.primary').click();
      assert.equal(await group.locator('.dirty-dot').count(), 0);
      await edit();
      await photo.locator('[data-picture-placement]').selectOption('image-left');
      await photo.locator('.dt-width-controls select').selectOption('%');
      await photo.locator('.dt-width-controls input').fill('75');
      await photo.locator('.dt-share input').press('Home');
      await photo.locator('.dt-caption-input input').fill('Plan A');
      await capture('photo');
      await photo.locator('.primary').click();
      const tag = '<!-- mynode-width=75% layout=image-left share=25 caption=Plan%20A -->';
      await saveAs(source.replace(parts[5], parts[5] + tag));
      await check('.dt-live-pair', false, 'left');
      await modes.nth(3).click();
      await check('.dt-picture-pair', false, 'left');
      assert.equal(await group.locator('.preview .dt-picture-caption').first().textContent(), 'Plan A');
      assert.ok(!(await group.locator('.preview').innerText()).includes('mynode-width'));
      await modes.nth(0).click();
      await undo();
      await edit();
      await photo.locator('[data-picture-placement]').selectOption('center');
      await photo.locator('.dt-width-controls select').selectOption('px');
      await photo.locator('.dt-width-controls input').fill('280');
      await photo.locator('.primary').click();
      await saveAs(source.replace(parts[5], parts[5] + '<!-- mynode-width=280 align=center -->'));
      const centered = group.locator('.cm-live-image .dt-picture').first();
      await centered.locator('img').waitFor();
      const offset = await centered.evaluate((el) => {
        const img = el.getBoundingClientRect(),
          area = el.parentElement.getBoundingClientRect();
        return [img.width, Math.abs(img.left + img.right - area.left - area.right)];
      });
      assert.ok(Math.abs(offset[0] - 280) < 1 && offset[1] < 2);
      await centered.hover();
      await centered.locator('.dt-picture-edit').click();
      await photo.locator('.dt-layout-actions button').first().click();
      await saveAs(source);
      await check('.dt-live-pair');
      const handle = first.locator('.image-grip');
      await first.hover();

      const initial = await first.locator('img').evaluate((img) => img.clientWidth);
      const drag = async () => {
        const grip = await handle.boundingBox();
        await p.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await p.mouse.down();
        await p.mouse.move(grip.x + grip.width / 2 - 60, grip.y + grip.height / 2, { steps: 5 });
        await p.mouse.up();
      };
      // Simulate the OS taking the pointer away before release. A partial drag must not persist.
      await handle.evaluate((el) => {
        el.addEventListener(
          'pointerdown',
          (event) => {
            el.addEventListener('pointermove', () => el.releasePointerCapture(event.pointerId), {
              once: true,
            });
          },
          { once: true },
        );
      });
      await drag();
      await check('.dt-live-pair');
      assert.equal(await first.locator('img').evaluate((img) => img.clientWidth), initial);
      assert.equal(await group.locator('[data-resizing],.note-label .dirty-dot').count(), 0);
      assert.equal(await read(), source);
      await drag();
      if (await group.locator('.note-save').isEnabled()) await group.locator('.note-save').click();
      await group.locator('.note-label .dirty-dot').waitFor({ state: 'hidden' });
      for (let i = 0; i < 60 && (await read()) === source; i++) await p.waitForTimeout(80);
      const resized = /mynode-width=(\d+) layout=inherit/.exec(await read());
      assert.ok(resized && Number(resized[1]) < initial - 45);
      await undo();
      console.log('PASS inspect / placement / width / ratio / caption / drag / reset / undo');
      await p.locator('[data-settings]').first().click();
      await p.locator('.prefs nav button').filter({ hasText: 'Markdown' }).first().click();
      const settings = p.locator('.prefs .dt-layout-options');
      await settings.waitFor();
      assert.equal(await settings.locator('[role=switch]').count(), 6);
      assert.equal(await settings.locator('input[type=number]').inputValue(), '640');
      assert.equal(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 2), true);
      await capture('settings');
      await settings.locator('select').last().selectOption('compact');
      await settings.locator('[role=switch]').nth(1).click();
      await p.locator('.prefs .modal-actions > button.primary').click();
      await p.locator('.prefs').waitFor({ state: 'hidden' });
      await group.locator('.editor-host.live[data-density=compact]').waitFor();
      await group.locator('.cm-live-image .dt-picture img').first().waitFor();
      assert.equal(await group.locator('.dt-live-pair').count(), 0);
      assert.ok(
        (await group
          .locator('.cm-live-image .dt-picture img')
          .first()
          .evaluate((img) => img.getBoundingClientRect().width)) <= 641,
      );
      assert.equal(await read(), source);
      console.log('PASS layout preferences / cap / no implicit save');
    },
    async ({ root, profile }) => {
      await writeFile(
        path.join(profile, 'appearance.json'),
        JSON.stringify({ theme: locale === 'zh-CN' ? 'lavender' : locale === 'en-US' ? 'light' : 'dark' }),
      );
      await writeFile(path.join(profile, 'workspace.json'), JSON.stringify({ root }));
      await writeFile(path.join(root, file), source);
      await writeFile(path.join(root, 'Legacy.md'), longNote);
      await writeFile(path.join(root, 'plan.png'), graphic(1160, 670, '#A5B5ED'));
      await writeFile(path.join(root, 'shelf.png'), graphic(1648, 670, '#8AC7B4'));
      await writeFile(path.join(root, 'wide.png'), graphic(4624, 784, '#A4AEC1'));
    },
  );
  console.log('PASS layout', locale);
}
