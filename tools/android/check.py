#!/usr/bin/env python3
"""Check the two preview ABIs before installing either APK."""
import json
import os
from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile

tools = Path(os.environ['ANDROID_HOME']) / 'build-tools/37.0.0'
app = Path('apps/desktop')
version = json.loads((app / 'package.json').read_text())['version']
packages = app / 'src-tauri/gen/android/app/build/outputs/apk'
output = Path('output/android')
output.mkdir(parents=True, exist_ok=True)
wanted = {'arm64-v8a', 'x86_64'}
selected = {}
for apk in packages.rglob('*-debug.apk'):
    if 'universal' in apk.parts:
        continue
    with ZipFile(apk) as archive:
        libs = [p for p in archive.namelist() if p.endswith('/libdotmorn_one_lib.so')]
        assert len(libs) == 1, libs
        abi = libs[0].split('/')[1]
        if abi not in wanted:
            continue
        assert abi not in selected, 'Duplicate APK for ' + abi
        assert archive.testzip() is None, apk
        # Tauri embeds web assets in the Rust library, not the APK assets dir.
        library = archive.read(libs[0])
        bundle = list((app / 'dist-mobile/assets').glob('*.js'))
        assert bundle and all(f.name.encode() in library for f in bundle), 'Stale mobile web assets'
        assert all(part not in library for part in [b'pdf.worker', b'mermaid-', b'/assets/App-'])
        del library
        assert not any(n.endswith('dotmorn-mcp') or n.endswith('.exe') for n in archive.namelist())
    info = subprocess.check_output([tools / 'aapt2', 'dump', 'badging', apk], text=True)
    assert "package: name='app.dotmorn.one.preview'" in info
    assert "versionName='" + version + "'" in info
    assert "launchable-activity: name='app.dotmorn.one.preview.MainActivity'" in info
    for unsafe in ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'MANAGE_EXTERNAL_STORAGE', 'POST_NOTIFICATIONS']:
        assert 'android.permission.' + unsafe not in info, unsafe
    subprocess.run([tools / 'apksigner', 'verify', str(apk)], check=True)
    subprocess.run([tools / 'zipalign', '-c', '-P', '16', '4', apk], check=True)
    selected[abi] = apk
assert selected.keys() == wanted, selected
for abi, apk in selected.items():
    dest = output / ('DotMorn-One-' + abi + '-debug.apk')
    shutil.copyfile(apk, dest)
    print('Verified', dest, dest.stat().st_size, 'bytes')
