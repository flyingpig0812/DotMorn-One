"""Exercise the Rust credential round trip on an isolated Linux session bus."""
from pathlib import Path
import os
import secrets
import subprocess
import tempfile


def run():
    # Build before changing HOME so rustup/cargo can still find the user's
    # compiler. Only the test executable will see the temporary keyring.
    import json
    build = subprocess.run([
        'cargo', 'test', '--locked', '-p', 'dotmorn-sync', '--test', 'local',
        '--no-run', '--message-format=json'
    ], check=True, text=True, stdout=subprocess.PIPE)
    binary, = [
        r['executable'] for r in map(json.loads, build.stdout.splitlines())
        if r.get('reason') == 'compiler-artifact' and r.get('executable')
        and r['target']['name'] == 'local' and r['profile']['test']
    ]
    with tempfile.TemporaryDirectory(prefix='dotmorn-secrets-') as folder:
        home = Path(folder)
        for name in ['data', 'runtime', 'config', 'cache', 'runtime/keyring']:
            (home / name).mkdir(mode=0o700)
        env = dict(os.environ, HOME=folder, XDG_DATA_HOME=str(home / 'data'),
                   XDG_CONFIG_HOME=str(home / 'config'), XDG_CACHE_HOME=str(home / 'cache'),
                   XDG_RUNTIME_DIR=str(home / 'runtime'), DOTMORN_TEST_PRIVATE_KEYRING='1',
                   GNOME_KEYRING_CONTROL=str(home / 'runtime/keyring'))
        env.pop('DBUS_SESSION_BUS_ADDRESS', None)
        subprocess.run(['dbus-run-session', '--', 'bash', '-ec', '''
          gnome-keyring-daemon --unlock --components=secrets >/dev/null
          exec "$1" --exact local_and_external_are_offline_and_isolated
        ''', 'isolated-keyring', binary], env=env, input=secrets.token_hex(24).encode(),
                       timeout=55, check=True)


if __name__ == '__main__':
    run()
