"""Prove the supported hover signatures against the pinned Koka compiler."""
import argparse
import json
from pathlib import Path
import signal
import subprocess
import tempfile
from time import sleep

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--compiler', type=Path, required=True)
args = parser.parse_args()
compiler = args.compiler.resolve(strict=True)


def timed_out(signum, frame):
    raise TimeoutError('Timed out waiting for Koka LSP')


with tempfile.TemporaryDirectory(prefix='koka-hover-') as tmp:
    root = Path(tmp)
    file = root/'effects.kk'
    text = (ROOT/'effects.kk').read_text(encoding='utf-8')
    file.write_text(text, encoding='utf-8')
    process = subprocess.Popen([compiler,'--language-server','--target=jsnode','-j1','--lsstdio'],
        stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,cwd=root)
    def send(method, params, ident=None):
        msg = {'jsonrpc':'2.0', 'method':method, 'params':params}
        if ident is not None:
            msg['id'] = ident
        data = json.dumps(msg).encode()
        process.stdin.write(f'Content-Length: {len(data)}\r\n\r\n'.encode() + data)
        process.stdin.flush()
    def read(ident):
        while True:
            size = None
            for line in iter(process.stdout.readline,b''):
                if line == b'\r\n':
                    break
                if line.lower().startswith(b'content-length:'):
                    size = int(line.split(b':')[1])
            if not size or size > 1_000_000:
                raise RuntimeError('Invalid Koka LSP frame')
            reply = json.loads(process.stdout.read(size))
            if reply.get('id') == ident:
                if 'error' in reply:
                    raise RuntimeError(reply['error'])
                return reply['result']
    signal.signal(signal.SIGALRM,timed_out)
    signal.alarm(20)
    try:
        send('initialize',{'processId':None,'rootUri':root.as_uri(),'capabilities':{}},1)
        assert read(1)['capabilities']['hoverProvider']
        send('initialized',{})
        uri = file.as_uri()
        send('textDocument/didOpen',{'textDocument':{'uri':uri,'languageId':'koka','version':1,'text':text}})
        checks = {}
        ident = 1
        for name in ('double','say','answer'):
            line = next(i for i,row in enumerate(text.splitlines()) if row.startswith('pub fun '+name+'('))
            for _ in range(20):
                ident += 1
                send('textDocument/hover',{'textDocument':{'uri':uri},'position':{'line':line,'character':9}},ident)
                hover = read(ident)
                if hover:
                    value = hover['contents']['value']
                    assert f'fun {name} ' in value
                    checks[name] = value
                    break
                sleep(.1)
            else:
                raise RuntimeError('No hover for '+name)
        assert '-> int\n' in checks['double']
        assert 'console/console ()' in checks['say']
        assert '-> ask int' in checks['answer'], checks['answer']
        print(json.dumps(checks))
    finally:
        signal.alarm(0)
        process.terminate()
        process.wait(timeout=5)
