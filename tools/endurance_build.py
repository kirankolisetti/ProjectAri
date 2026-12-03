"""Attach the same foreground workload to two standalone QA builds and verify game bytes."""
import argparse
import hashlib
import json
import re
from pathlib import Path

PACK = re.compile(r'(<script id="apartment-data" type="application/json">)(.*?)(</script>)', re.S)
QA_MODULES = ('browser-smoke.mjs', 'endurance-route.mjs', 'endurance-page.mjs')


def digest(value):
    return hashlib.sha256(value).hexdigest()


def create_pair(baseline, candidate, output):
    baseline, candidate, output = map(Path, (baseline, candidate, output))
    output.mkdir(parents=True, exist_ok=True)
    candidate_text = candidate.read_text()
    runner = json.loads(PACK.search(candidate_text)[2])['modules']
    manifest = {}
    for source, name, mode in [(baseline, 'Baseline', 'endurance-baseline'), (candidate, 'Candidate', 'endurance')]:
        html = source.read_text()
        match = PACK.search(html)
        data = json.loads(match[2])
        original_modules = dict(data['modules'])
        for module in QA_MODULES:
            data['modules'][module] = runner[module]
        packed = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
        html = (html[:match.start(2)] + packed + html[match.end(2):]).replace(
            '<html lang="en" data-qa-runner', '<html lang="en" data-endurance="'+mode+'" data-qa-runner', 1)
        assert ('data-endurance="'+mode+'"') in html
        target = output / (name+'-Endurance.html')
        target.write_text(html)
        checked = json.loads(PACK.search(target.read_text())[2])
        assert all(checked['modules'][k] == v for k,v in original_modules.items() if k not in QA_MODULES)
        assert checked['media'] == data['media'] and checked['css'] == data['css']
        manifest[name] = {'sourceQA':digest(source.read_bytes()), 'runnerHTML':digest(target.read_bytes()),
                          'gameModulesChecked':len(set(original_modules)-set(QA_MODULES)),
                          'identicalMediaEntries':len(checked['media'])}
    (output / 'pair.json').write_text(json.dumps(manifest, indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ['baseline', 'candidate', 'output']:
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    create_pair(args.baseline, args.candidate, args.output)
