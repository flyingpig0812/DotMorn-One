#!/usr/bin/env python3
"""Validate the unsigned simulator app using a new, disposable iPhone only."""
from pathlib import Path
import base64
import json
import plistlib
import subprocess
import sys
import time
import uuid

IDENTIFIER = 'app.dotmorn.one.preview'


def sim(*args, timeout=120):
    return subprocess.check_output(
        ['xcrun', 'simctl', *map(str, args)], text=True, timeout=timeout
    ).strip()


def bundle(directory):
    version = json.loads(Path('apps/desktop/package.json').read_text())['version']
    for plist in sorted(directory.rglob('*.app/Info.plist'), key=lambda p: len(p.parts)):
        with plist.open('rb') as stream:
            meta = plistlib.load(stream)
        if meta.get('CFBundleIdentifier') != IDENTIFIER:
            continue
        if 'iPhoneSimulator' not in meta.get('CFBundleSupportedPlatforms', []):
            continue
        assert meta['CFBundleShortVersionString'] == version, 'unexpected bundle version'
        return plist.parent
    raise FileNotFoundError('DotMorn One Preview arm64 simulator .app missing')


def fresh_device():
    inventory = json.loads(sim('list', '--json'))
    runtimes = sorted(
        (r for r in inventory['runtimes'] if r.get('isAvailable') and '.iOS-' in r['identifier']),
        key=lambda r: tuple(map(int, r['version'].split('.'))), reverse=True)
    for runtime in runtimes:
        for spec in runtime.get('supportedDeviceTypes', inventory['devicetypes']):
            if spec['name'].startswith('iPhone'):
                device = sim('create', 'DotMorn-QA-' + uuid.uuid4().hex[:8],
                             spec['identifier'], runtime['identifier'])
                return str(uuid.UUID(device)).upper()
    raise RuntimeError('Install an iOS simulator runtime in Xcode')


def launch(device, home):
    sim('launch', device, IDENTIFIER)
    for _ in range(120):
        for local in home.glob('**/Libraries/Local'):
            profile = local.parent.parent / 'Runtime'
            for index in profile.glob('index-rust/*/content.sqlite'):
                with index.open('rb') as handle:
                    if handle.read(16) == b'SQLite format 3\x00':
                        time.sleep(2)
                        return local
        time.sleep(0.5)
    raise TimeoutError('Mobile bootstrap did not create an app-owned library and index')


def smoke(directory, output):
    app = bundle(directory)
    output.mkdir(parents=True, exist_ok=True)
    device = fresh_device()
    try:
        sim('boot', device)
        sim('bootstatus', device, '-b', timeout=420)
        sim('install', device, app)
        home = Path(sim('get_app_container', device, IDENTIFIER, 'data')).resolve(strict=True)
        assert device.lower() in (p.lower() for p in home.parts)
        root = launch(device, home).resolve(strict=True)
        assert root.is_relative_to(home)
        sim('terminate', device, IDENTIFIER)
        files = json.loads(Path('tests/fixtures/portable.json').read_text())
        originals = {}
        for filename, content in files.items():
            dest = (root / filename).resolve()
            assert dest.is_relative_to(root)
            dest.parent.mkdir(parents=True, exist_ok=True)
            originals[dest] = content.encode() if isinstance(content, str) else base64.b64decode(content['base64'])
            with dest.open('xb') as handle:
                handle.write(originals[dest])
        assert launch(device, home).resolve() == root
        time.sleep(4)
        sim('io', device, 'screenshot', output / 'ios.png')
        for path, data in originals.items():
            assert path.read_bytes() == data, path.name
        sim('terminate', device, IDENTIFIER)
        subprocess.run(['ditto', '-c', '-k', '--keepParent', app, output / 'DotMorn-One-iOS-Simulator.zip'], check=True)
        print('PASS iOS simulator bootstrap, restart, six files preserved and screenshot')
    finally:
        # Never address an existing simulator by name, alias or "booted".
        try:
            sim('shutdown', device)
        finally:
            sim('delete', device)


if __name__ == '__main__':
    smoke(Path(sys.argv[1]), Path(sys.argv[2]))
