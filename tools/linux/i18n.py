"""Run with the same WebKitGTK and private Xvfb setup as smoke.py."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from smoke import run


def verify(root, invoke, until, execute):
    def click(selector):
        until(lambda: execute("""
            const item=document.querySelector(arguments[0]);
            if (!item || item.disabled) return false;
            item.click();
            return true;
        """, selector))

    def select(locale, caption):
        until(lambda: execute("""
            const selector=document.querySelector('.prefs option[value="en-US"]')?.parentElement;
            if(!selector)return false;
            selector.value=arguments[0];
            selector.dispatchEvent(new Event('change',{bubbles:true}));
            return true;
        """, locale))
        until(lambda: execute("""
            return document.documentElement.lang===arguments[0] &&
                document.querySelector('[data-settings]').getAttribute('aria-label')===arguments[1];
        """, locale, caption))

    print('WebKit language', execute('return [navigator.language, document.documentElement.lang]'), flush=True)
    click('[data-item="设置.md"]')
    until(lambda: execute("return !!document.querySelector('.primary-group .cm-content')"))
    click('[data-settings]')
    select('en-US', 'Settings')
    select('zh-TW', '設定')
    select('zh-CN', '设置')
    select('en-US', 'Settings')
    click('.prefs .modal-actions > button.primary')
    until(lambda: execute("return !document.querySelector('.prefs')"))
    assert execute("return document.querySelector('.note-label h1').textContent") == "设置"
    assert (root / '设置.md').read_text() == '# 设置\n- [ ] 任务\n'
    print('PASS GTK locale preview, save and unchanged Markdown', flush=True)


def check_restart(root, invoke, until, execute):
    assert execute("return document.documentElement.lang") == 'en-US'
    assert execute("return document.querySelector('[data-settings]').getAttribute('aria-label')") == 'Settings'
    print('PASS GTK language persisted after restart', flush=True)


if __name__ == '__main__':
    os.environ['DOTMORN_TEST_LOCALE'] = 'en-US'
    with TemporaryDirectory(prefix='dotmorn-linux-language-') as temp:
        run(Path(sys.argv[1]), Path(temp), scenario=verify,
            prepare=lambda root, profile: (root / '设置.md').write_text('# 设置\n- [ ] 任务\n'))
        run(Path(sys.argv[1]), Path(temp), scenario=check_restart, reopen=True)
