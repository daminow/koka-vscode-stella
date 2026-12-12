"""Compile and run the starter and solved Koka exercises."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--compiler', type=Path, required=True)
parser.add_argument('--report', type=Path)
args = parser.parse_args()
practice = Path(__file__).resolve().parents[1] / 'practice'
tasks = {
    'delivery': (['0', '3', '10'], ['5', '11', '25']),
    'scoreboard': (['Ready', 'Ready'], ['Score 7', 'Score 12']),
    'mission': (['WAIT', 'WAIT'], ['WAIT', 'GO']),
}
version = subprocess.check_output([args.compiler, '--version'], text=True).splitlines()[0]
with tempfile.TemporaryDirectory(prefix='koka-practice-') as temporary:
    for name, expectations in tasks.items():
        for label, expected in zip(('starter', 'solution'), expectations):
            exercise = practice if label == 'starter' else practice / 'solutions'
            proc = subprocess.run(
                [args.compiler, '--target=jsnode', '-j1', '-O2', '-v0', '--execute',
                 f'--outputdir={Path(temporary) / label / name}', exercise / f'{name}.kk'],
                check=True, text=True, capture_output=True, timeout=90,
            )
            assert proc.stdout.splitlines() == expected, (name, label, proc.stdout, proc.stderr)
result = {'compiler':version, 'passed': list(tasks), 'executions': 2 * len(tasks)}
if args.report:
    args.report.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
