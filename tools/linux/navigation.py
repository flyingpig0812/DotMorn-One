"""Sidebar regression in an isolated WebKitGTK display, using the smoke.py fixture."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from smoke import run


def verify(root, invoke, until, execute):
    def click(selector):
        until(lambda: execute("""
            const button = document.querySelector(arguments[0]);
            if (!button || button.disabled) return false;
            button.click();
            return true;
        """, selector))

    def expect_pins(ids):
        until(lambda: execute("""
            return Array.from(document.querySelectorAll('[data-shortcut]'), n => n.dataset.shortcut).join() === arguments[0];
        """, ids))

    def context(tool):
        until(lambda: execute("""
            const button = document.querySelector('[data-shortcut="' + arguments[0] + '"] .rail-button');
            if (!button || button.disabled) return false;
            button.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, button:2}));
            return true;
        """, tool))

    expect_pins('newNote,daily,graph,attachments')
    if execute("return !!document.querySelector('.app.rail-collapsed')"):
        click('.navigation-heading .panel-toggle')
    click('.rail-create-menu')
    until(lambda: execute("return document.querySelectorAll('[data-kind=rail] [data-open]').length === 3"))
    execute("""document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Escape'}))""")
    until(lambda: execute("return !document.querySelector('[data-kind=rail]')"))
    click('[data-more-tools]')
    click('[data-pin=canvas]')
    expect_pins('newNote,daily,graph,attachments,canvas')
    context('canvas')
    click('[data-kind=rail] [data-move=up]')
    expect_pins('newNote,daily,graph,canvas,attachments')
    context('graph')
    click('[data-unpin=graph]')
    expect_pins('newNote,daily,canvas,attachments')
    click('[data-more-tools]')
    click('[data-customize-rail]')
    click('[data-rail-id=maintenance] input')
    expect_pins('newNote,daily,canvas,attachments,maintenance')
    click('.prefs header button')
    expect_pins('newNote,daily,canvas,attachments')
    click('.rail-primary .rail-button:last-child')
    until(lambda: execute("return !document.querySelector('[data-more-tools]') && !!document.querySelector('.task-tools .rail-button')"))
    click('.rail-primary .rail-button:first-child')
    expect_pins('newNote,daily,canvas,attachments')
    assert (root / '例子.md').read_text() == '# Example\n'
    print('PASS GTK default sidebar, keyboard, pin, move, unpin, settings preview, cancel and tasks', flush=True)


def restart(root, invoke, until, execute):
    until(lambda: execute("""
        return Array.from(document.querySelectorAll('[data-shortcut]'), n => n.dataset.shortcut).join() === 'newNote,daily,canvas,attachments';
    """))
    print('PASS GTK pinned shortcuts and ordering survive restart', flush=True)


if __name__ == '__main__':
    os.environ['DOTMORN_TEST_LOCALE'] = 'en-US'
    with TemporaryDirectory(prefix='dotmorn-linux-navigation-') as temp:
        run(Path(sys.argv[1]), Path(temp), scenario=verify,
            prepare=lambda root, profile: (root / '例子.md').write_text('# Example\n'))
        run(Path(sys.argv[1]), Path(temp), scenario=restart, reopen=True)
