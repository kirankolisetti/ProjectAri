"""Check a tested private build in desktop Chrome and Blender on macOS."""
import argparse
import errno
import hashlib
import json
import os
import secrets
import signal
import subprocess
import sys
import tempfile
import threading
from datetime import datetime
from functools import partial
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


HERE = Path(__file__).resolve().parent
PAGES = {
    '/qa': 'candidate/ProjectAri-Browser-Test.html',
    '/play': 'candidate/Aris-Apartment.html',
    '/baseline': 'foreground/Baseline-Endurance.html',
    '/candidate': 'foreground/Candidate-Endurance.html',
}
MODEL = 'candidate/Six-motions.glb'
POSES = 'candidate/hero-verified-poses.json'


def save_json(path, value):
    contents = json.dumps(value, indent=2, allow_nan=False)
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as f:
        f.write(contents + '\n')
    os.replace(f.name, path)


def verified_inputs(root):
    manifest = json.loads((root/'Run-manifest.json').read_text())
    for relative in [*PAGES.values(), MODEL, POSES]:
        actual = hashlib.sha256((root/relative).read_bytes()).hexdigest()
        if actual != manifest['rawFiles'][relative]['sha256']:
            raise ValueError(f'Input hash mismatch for {relative}')
    return manifest


def run_blender(binary, root, results, source):
    log = results/'blender.log'
    review = results/'blender-review.json'
    status = results/'blender-status.json'
    command = [str(binary), '--background', '--factory-startup', '--disable-autoexec',
               '--python-exit-code', '1', '--python', str(HERE/'review_blender.py'),
               '--', str(root/MODEL), str(root/POSES), str(review)]
    report = {'status': 'running', 'executable': str(binary), 'log': log.name,
              'candidate': source['candidate'], 'testedGLB': source['rawFiles'][MODEL]['sha256']}
    save_json(status, report)
    try:
        with log.open('w') as f:
            done = subprocess.run(command, stdout=f, stderr=subprocess.STDOUT, timeout=420)
        report['returnCode'] = done.returncode
        if done.returncode < 0:
            report['signal'] = signal.Signals(-done.returncode).name
        if done.returncode:
            raise RuntimeError(f'Blender exited with code {done.returncode}. See {log.name}.')
        metrics = json.loads(review.read_text())
        capture = json.loads((root/POSES).read_text())
        if (metrics['bones'] != len(capture['bones']) or len(metrics['clips']) != 6 or
                metrics['frames'] != len(capture['frames']) or set(metrics['morphs']) != set(capture['morphs'])):
            raise ValueError('Blender did not evaluate the tested armature and all six actions.')
        report.update(status='passed', review=review.name, blender=metrics['blender'])
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired, RuntimeError) as e:
        report.update(status='failed', error=str(e))
    save_json(status, report)
    print(f"Blender {report['status']}. {status}", flush=True)
    return report['status'] == 'passed'


def passed_chrome(check):
    """Require the original packaged smoke checks, foreground focus and an identified GPU."""
    smoke = check.get('smoke') or {}
    gpu = check.get('renderer') or ''
    checks = smoke.get('checks') or []
    expected = ['Apartment renders with Ari’s rig', 'W moves Ari forward',
                'Paused game ignores movement', 'Escape resumes gameplay']
    return (check.get('macChrome') is True and check.get('webgl2') is True and
            check.get('visible') is True and check.get('focused') is True and
            isinstance(gpu, str) and bool(gpu) and
            not any(w in gpu.lower() for w in ('swiftshader', 'llvmpipe', 'software rasterizer', 'apple software renderer')) and
            smoke.get('suite') == 'apartment-smoke-v1' and smoke.get('status') == 'passed' and
            isinstance(checks, list) and len(checks) == 4 and
            all(isinstance(c,dict) and c.get('name') == name and c.get('status') == 'passed'
                for c,name in zip(checks,expected)) and checks[0].get('bones') == 52 and
            checks[0].get('lastRenderDrawCalls', 0) > 0 and checks[1].get('displacementM', 0) >= .25)


class Handler(BaseHTTPRequestHandler):
    def __init__(self, *args, root, results, token, source, **kwargs):
        self.root, self.results, self.token, self.source = root, results, token, source
        super().__init__(*args, **kwargs)

    @property
    def origin(self):
        return f'http://127.0.0.1:{self.server.server_port}'

    def correct_host(self):
        return self.headers.get('Host') == self.origin[7:]

    def log_message(self, fmt, *args):
        pass

    def headers_for(self, mime, size):
        self.send_response(HTTPStatus.OK)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(size))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'SAMEORIGIN')
        self.end_headers()

    def do_GET(self):
        if not self.correct_host():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        route = urlsplit(self.path).path
        if route == '/':
            body = (HERE/'desktop-access.html').read_bytes().replace(b'__CHECK_TOKEN__', self.token.encode())
            body = body.replace(b'<!-- foreground recorder -->', b'<meta name="foreground-recorder" content="enabled">')
            self.headers_for('text/html; charset=utf-8', len(body))
            self.wfile.write(body)
        elif route in PAGES:
            relative = PAGES[route]
            body = (self.root/relative).read_bytes()
            if hashlib.sha256(body).hexdigest() != self.source['rawFiles'][relative]['sha256']:
                self.send_error(HTTPStatus.CONFLICT, 'The packaged file changed after the launcher started.')
                return
            self.headers_for('text/html; charset=utf-8', len(body))
            self.wfile.write(body)
        elif route == '/blender-status':
            path = self.results/'blender-status.json'
            body = path.read_bytes() if path.exists() else b'{"status":"waiting"}'
            self.headers_for('application/json', len(body))
            self.wfile.write(body)
        else:
            self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self):
        if (not self.correct_host() or self.path not in ('/chrome-result', '/foreground-progress', '/foreground-result') or
            self.headers.get('Origin') != self.origin or self.headers.get('X-Ari-Check') != self.token):
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            limit = 8_000_000 if self.path == '/foreground-result' else 40000
            if not 0 < size <= limit:
                raise ValueError('Unexpected result size')
            report = json.loads(self.rfile.read(size))
            if not isinstance(report, dict):
                raise ValueError('Expected a Chrome report')
            if self.path == '/chrome-result':
                ok = bool(passed_chrome(report))
                report.update(status='passed' if ok else 'failed', candidate=self.source['candidate'],
                              testedHTML=self.source['rawFiles'][PAGES['/qa']]['sha256'])
                path = self.results/'chrome.json'
            else:
                mode = report['mode']
                if mode not in ('endurance', 'endurance-baseline'):
                    raise ValueError('Unknown foreground workload')
                start = datetime.fromisoformat(report['startedAt'].replace('Z','+00:00'))
                kind = 'result' if self.path == '/foreground-result' else 'progress'
                if kind == 'progress' and report.get('status') != 'running':
                    raise ValueError('Expected a running foreground timer')
                if kind == 'result' and (report['status'] not in ('passed','failed') or
                        not isinstance(report['checkpoints'], list) or not isinstance(report['events'], list)):
                    raise ValueError('Incomplete foreground record')
                path = self.results / f"{mode}-{start.strftime('%Y%m%dT%H%M%S%f')}-{kind}.json"
            save_json(path, report)
        except (TypeError, ValueError, KeyError, AttributeError) as e:
            self.send_error(HTTPStatus.BAD_REQUEST, str(e))
            return
        print(f"Chrome {report['status']}. {path}", flush=True)
        reply = json.dumps({'status':report['status']}).encode()
        self.headers_for('application/json', len(reply))
        self.wfile.write(reply)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path, help='Directory containing Run-manifest.json')
    parser.add_argument('--output', type=Path, help='Parent for a fresh result directory')
    parser.add_argument('--blender', type=Path, default=Path('/Applications/Blender.app/Contents/MacOS/Blender'))
    parser.add_argument('--port', type=int, default=48732)
    parser.add_argument('--check', action='store_true', help='Verify all input hashes and exit')
    parser.add_argument('--blender-only', action='store_true', help='Run the Blender review without starting another server')
    timed = parser.add_mutually_exclusive_group()
    timed.add_argument('--foreground', dest='foreground', action='store_const', const='pair',
                       help='Open both timed Chrome runs and save their progress and results')
    timed.add_argument('--foreground-candidate', dest='foreground', action='store_const', const='candidate',
                       help='Run the five-minute warm-up and 60-minute candidate in Chrome')
    parser.add_argument('--no-open', action='store_true', help='Print the URL without opening Chrome')
    args = parser.parse_args()
    root = args.evidence.resolve()
    source = verified_inputs(root)
    print('Verified player, QA, both endurance pages, six-motion GLB and pose samples.',flush=True)
    if args.check:
        return
    output = (args.output or root).resolve()
    output.mkdir(parents=True, exist_ok=True)
    results = Path(tempfile.mkdtemp(prefix='Blender-check-' if args.blender_only else 'Desktop-check-', dir=output))
    if args.blender_only:
        return 0 if run_blender(args.blender.resolve(), root, results, source) else 1
    token = secrets.token_urlsafe(24)
    handler = partial(Handler, root=root, results=results, token=token, source=source)
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), handler)
    except OSError as e:
        if e.errno != errno.EADDRINUSE:
            raise
        server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
    url = f'http://127.0.0.1:{server.server_port}/'
    if args.foreground:
        url += '?run=foreground'
        if args.foreground == 'candidate':
            url += '&build=candidate'
    save_json(results/'session.json', {'url':url,'candidate':source['candidate'],'results':str(results)})
    print(f'Desktop check {url}\nResults {results}\nKeep this Terminal window open. Control-C stops the server.', flush=True)
    worker = None
    if not args.foreground:
        worker = threading.Thread(target=run_blender, args=(args.blender.resolve(),root,results,source))
        worker.start()
    with server:
        if not args.no_open:
            launch = subprocess.run(['/usr/bin/open','-a','Google Chrome',url],check=False)
            if launch.returncode:
                print(f'Open {url} in Google Chrome.',flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
    if worker:
        worker.join()


if __name__ == '__main__':
    sys.exit(main())
