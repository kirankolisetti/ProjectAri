"""Build the static site and a standalone HTML edition, including all assets, with Python 3."""
import base64
import hashlib
import json
import mimetypes
import posixpath
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
OFFLINE = ROOT.parent / 'Aris-Apartment.html'
OFFLINE_TEST = ROOT.parent / 'ProjectAri-Browser-Test.html'
TEXT = {'.html', '.css', '.js', '.mjs', '.txt'}
MEDIA = {'.jpg', '.jpeg', '.png', '.webp', '.svg', '.glb', '.bin', '.woff2', '.ogg', '.wav', '.hdr'}
MODULES = {'.js', '.mjs'}
IMPORT = re.compile(r"""(?P<prefix>\b(?:from|import)\s*|\bimport\s*\(\s*)['"](?P<path>[^'"\n]+)['"]""")
RELATIVE_URL = re.compile(r"""new URL\(([^;\n]+?),\s*import\.meta\.url\)""")
STRING = re.compile(r"""(?P<quote>['"])(?P<path>(?:\.{0,2}/)?(?:assets|world|character)/[\w/.-]+\.(?:jpg|jpeg|png|webp|glb|svg|ogg|wav|hdr))(?P=quote)""")
CSS_URL = re.compile(r"""url\(\s*['"]?([^'")]+)['"]?\s*\)""")
ENTRY = re.compile(r'<script\s+type="module"\s+src="([^"]+)"></script>')

def rel(source, request):
    return posixpath.normpath(posixpath.join(posixpath.dirname(source), request))

def files():
    runtime = list(ROOT.glob('*.mjs')) + [ROOT/'index.html', ROOT/'ui.css']
    for folder in ['assets', 'world', 'character', 'vendor']:
        runtime.extend(path for path in (ROOT/folder).rglob('*')
                       if path.is_file() and path.suffix.lower() in TEXT | MEDIA)
    # The portrait-turn sheet is a build input. The game loads its baked
    # materials directly from the rig.
    return {path.relative_to(ROOT).as_posix(): path for path in sorted(runtime)
            if path != ROOT/'assets/ari-portrait-turn.jpg'}

def inline_module(file, source, aliases, runtime):
    def mapped_import(match):
        spec = match['path']
        path = aliases.get(spec, rel(file, spec) if spec.startswith('.') else None)
        if path is None:
            return match[0]
        if path not in runtime:
            raise ValueError(f'{file} imports missing module {path}')
        return match['prefix'] + json.dumps('apartment/' + path)
    source = IMPORT.sub(mapped_import, source)
    if file.startswith('vendor/'):
        return source

    # In a Blob module, the browser cannot resolve a relative import.meta.url.
    # Embed a stable package path for module-relative texture and glTF requests.
    source = RELATIVE_URL.sub(lambda m: 'new URL(globalThis.__apartmentAsset(' +
                              m[1] + ', ' + json.dumps(file) + '))', source)
    # Direct image URLs in TextureLoader and gallery metadata are document-relative.
    def asset(match):
        if match['path'].startswith('../'):
            return match[0]
        path = rel('', match['path'])
        if path not in runtime:
            raise ValueError(f'{file} refers to missing asset {path}')
        return f'globalThis.__apartmentAsset({json.dumps(path)})'
    source = STRING.sub(asset, source)
    if file == 'ui.mjs':
        source = re.sub(r'(\bimage\.src\s*=\s*)(photo\.src)(\s*;)',
                        r'\1globalThis.__apartmentAsset(\2)\3', source)
    return source

BOOTSTRAP = """
<script>
(() => {
  const source = document.getElementById('apartment-data');
  const pack = JSON.parse(source.textContent);
  source.remove();
  const assets = Object.create(null);
  const imports = Object.create(null);
  for (const [name, [mime, bytes]] of Object.entries(pack.media)) {
    const binary = atob(bytes);
    const data = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
    assets[name] = URL.createObjectURL(new Blob([data], {type: mime}));
  }
  globalThis.__apartmentAsset = (request, parent = 'index.html') => {
    if (/^(?:blob:|data:)/.test(request)) return request;
    const path = new URL(request, new URL(parent, 'https://apartment.invalid/')).pathname.slice(1);
    if (!Object.hasOwn(assets, path)) throw new Error('Missing apartment asset ' + path);
    return assets[path];
  };
  const style = document.createElement('style');
  style.textContent = pack.css.replace(/@apartment:([^@]+)@/g, (_match, path) => assets[path]);
  document.head.append(style);
  for (const [path, code] of Object.entries(pack.modules)) {
    imports['apartment/' + path] = URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));
  }
  const map = document.createElement('script');
  map.type = 'importmap';
  map.textContent = JSON.stringify({imports});
  document.head.append(map);
})();
</script>"""

def offline_html(runtime, html):
    entries = ENTRY.findall(html)
    if not entries or any(rel('', entry) not in runtime for entry in entries):
        raise ValueError('The playable entry module is missing')
    map_tag = re.search(r'<script type="importmap">(.*?)</script>', html, re.S)
    aliases = {name: rel('', path) for name, path in json.loads(map_tag[1])['imports'].items()}
    html = html.replace(map_tag[0], '')
    html = re.sub(r'<link rel="(?:preload|stylesheet)"[^>]*>', '', html)
    html = ENTRY.sub(lambda m: '<script type="module">import ' + json.dumps('apartment/'+rel('', m[1])) + ';</script>', html)
    media = {}
    modules = {}
    licenses = {}
    for name, path in runtime.items():
        if path.suffix in MEDIA:
            mime = 'model/gltf-binary' if path.suffix == '.glb' else mimetypes.guess_type(name)[0] or 'application/octet-stream'
            media[name] = [mime, base64.b64encode(path.read_bytes()).decode('ascii')]
        elif path.suffix in MODULES:
            modules[name] = inline_module(name, path.read_text(), aliases, runtime)
        elif name.startswith('vendor/') and path.suffix == '.txt':
            licenses[name] = path.read_text()

    def css_url(match):
        path = rel('', match[1])
        if path not in media:
            raise ValueError(f'Stylesheet refers to missing asset {path}')
        return 'url("@apartment:' + path + '@")'
    css = CSS_URL.sub(css_url, runtime['ui.css'].read_text())
    pack = json.dumps(dict(media=media, modules=modules, css=css, licenses=licenses),
                      ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    return html.replace('</head>', '<script id="apartment-data" type="application/json">'+pack+'</script>'+BOOTSTRAP+'\n</head>')

def site_html(html, modules):
    # Resolve relative imports against this page, including those in nested
    # directories. Script src entries are fetched before import-map resolution.
    def imports(match):
        config = json.loads(match[1])
        config['imports'].update(modules)
        return '<script type="importmap">' + json.dumps(config) + '</script>'

    html = re.sub(r'<script type="importmap">(.*?)</script>', imports, html, count=1, flags=re.S)
    return ENTRY.sub(lambda m: m[0].replace(m[1], modules[m[1]]), html)


def write_standalone(path, html):
    temporary = path.with_suffix('.html.tmp')
    temporary.write_text(html)
    temporary.replace(path)
    print(f'Standalone: {path} ({path.stat().st_size/1048576:.2f} MiB)')

def build():
    runtime = files()
    appearance_module = runtime.pop('appearance.mjs')
    index = runtime['index.html'].read_text()
    panel = (ROOT/'tests/browser-smoke-panel.html').read_text()
    if len(ENTRY.findall(index)) != 1:
        raise ValueError('Expected one playable entry when adding the browser smoke test')
    test_page = ENTRY.sub(lambda m: panel + m[0], index)
    test_page = test_page.replace('<html lang="en">', '<html lang="en" data-qa-runner data-qa-status="running">')
    test_page = re.sub(r'<title>.*?</title>', '<title>ProjectAri · Browser smoke test</title>', test_page, count=1)
    write_standalone(OFFLINE, offline_html(runtime, index))
    runtime['browser-smoke.mjs'] = ROOT/'tests/browser-smoke.mjs'
    runtime['handling-tour.mjs'] = ROOT/'tests/handling-tour.mjs'
    runtime['posture-tour.mjs'] = ROOT/'tests/posture-tour.mjs'
    for name in ['endurance-route.mjs', 'endurance-page.mjs']:
        runtime[name] = ROOT/'tests'/name
    write_standalone(OFFLINE_TEST, offline_html(runtime, test_page))
    runtime['appearance.mjs'] = appearance_module
    runtime['appearance.html'] = ROOT/'appearance.html'
    def fingerprint(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()[:16]

    modules = {'./'+name: './'+name+'?v='+fingerprint(path) for name, path in runtime.items()
               if path.suffix in MODULES and not name.startswith('vendor/')}
    if 'character/ari.glb' in runtime:
        modules['./character/ari.js'] += '&model=' + fingerprint(runtime['character/ari.glb'])
    for name, path in runtime.items():
        destination = DIST / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        if name in ('index.html', 'appearance.html'):
            destination.write_text(site_html(path.read_text(), modules))
        else:
            shutil.copy2(path, destination)
    for name in ['motion-review.html', 'evidence/ari-photorealism.jpg', 'evidence/ari-ear-relief.jpg', 'evidence/ari-eye-clarity.jpg',
                 'evidence/ari-ear-and-grip.jpg',
                 'evidence/ari-jason-motion.mp4', 'evidence/ari-jason-postures.jpg',
                 'evidence/sofa-transfer.webm', 'evidence/live-posture.json']:
        destination = DIST / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT/'docs'/name, destination)
    review_link = ('<a href="./appearance.html" style="color:#b3f7c1">Inspect Ari’s appearance</a> · '
                   '<a href="./motion-review.html" style="color:#b3f7c1">Watch the motion comparison</a>')
    (DIST/'qa.html').write_text(site_html(test_page.replace('</aside>', review_link + '</aside>'), modules))
    print(f'Static site: {DIST} (including qa.html, appearance.html and motion-review.html)')

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, help='Put both standalone pages and dist/ in this directory')
    options = parser.parse_args()
    if options.output:
        folder = options.output.resolve()
        folder.mkdir(parents=True, exist_ok=True)
        OFFLINE, OFFLINE_TEST, DIST = folder/'Aris-Apartment.html', folder/'ProjectAri-Browser-Test.html', folder/'dist'
    build()
