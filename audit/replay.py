"""Replay the anonymous compiler and probe scores from the repository root."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path.cwd()
audit = root / 'audit'
data = json.loads((audit / 'runs.json').read_text())
probe = Path('tests/int/domain-probes.int.spec.ts')
modules = {'order': 'directory', 'addresses': 'identity'}
bin_dir = root / 'node_modules/.bin'
assert hashlib.sha256(probe.read_bytes()).hexdigest() == data['probe_sha256']
assert len({row['code'] for row in data['runs']}) == 1
(root / 'tmp').mkdir(exist_ok=True)
assert not (root / 'tmp').is_symlink()

for row in data['runs']:
    with tempfile.TemporaryDirectory(dir=root / 'tmp') as temp:
        folder = Path(temp)
        for name in modules:
            (folder / name).write_text(data['fixture'][name])
        subprocess.run(['git', 'apply', '--no-index', '-p0', '-'], cwd=folder,
                       input=row['diff'], text=True, check=True)
        files = []
        for name, package in modules.items():
            source = folder / 'src/packages' / package / (name + '.ts')
            source.parent.mkdir(parents=True)
            (folder / name).rename(source)
            files.append(source)
        subprocess.run([bin_dir / 'tsc', '--skipLibCheck', '--strict', '--moduleResolution',
                        'bundler', '--target', 'es2022', '--module', 'esnext',
                        '--removeComments', *files], cwd=folder, check=True)
        artifact = row['diff'] + '\n'
        for file in files:
            artifact += file.with_suffix('.js').read_text()
            file.unlink()
        assert hashlib.sha256(artifact.encode()).hexdigest() == row['sha256'], row['id']
        (folder / probe.parent).mkdir(parents=True)
        for file in [probe, 'tsconfig.json', 'vitest.config.mts', 'vitest.setup.ts']:
            shutil.copy(file, folder / file)
        result = subprocess.run([bin_dir / 'vitest', 'run', '--config', 'vitest.config.mts',
                                 '--reporter=json'], cwd=folder, text=True, capture_output=True)
        suites = json.loads(result.stdout)['testResults']
        assert len(suites) == 1 and suites[0]['name'] == str(folder / probe)
        cases = suites[0]['assertionResults']
        assert all(case['status'] in ('passed', 'failed') for case in cases)
        scores = {case['title']: int(case['status'] == 'passed') for case in cases}
        assert scores == row['checks'], row['id']
        print(row['id'], sum(scores.values()), '/', len(scores), flush=True)
