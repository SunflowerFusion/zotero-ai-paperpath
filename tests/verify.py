"""Verify a built XPI against the release digest and checked-in sources."""
import hashlib,json,sys,zipfile,re
from pathlib import Path
from xml.etree import ElementTree
src=Path(__file__).resolve().parents[1]
xpi=Path(sys.argv[1])
with xpi.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
expected=xpi.with_suffix('.xpi.sha256').read_text().split()[0]
assert sha==expected
with zipfile.ZipFile(xpi) as z:
    names=z.namelist()
    assert len(set(names))==len(names)
    assert json.loads(z.read('manifest.json'))['applications']['zotero']['id']=='r86zotero@local.research'
    manifest=json.loads(z.read("manifest.json"))
    app=manifest["applications"]["zotero"]
    assert app.get("update_url")=="https://github.com/SunflowerFusion/zotero-ai-paperpath/releases/latest/download/update.json"
    assert app.get("strict_max_version")
    updates=json.loads((xpi.parent/"update.json").read_text("utf8"))["addons"][app["id"]]["updates"]
    assert any(u["version"]==manifest["version"] and u["update_hash"]=="sha256:"+sha
               and u["update_link"].endswith("/v"+manifest["version"]+"/"+xpi.name) for u in updates)
    ElementTree.fromstring(z.read('content/preferences.xhtml'))
    runtime=0
    for n in names:
        assert not n.startswith('/') and not {'..','__pycache__','.git','profile','evidence','cache'}.intersection(n.split('/')),n
        assert not n.lower().endswith(('.sqlite','.pyc','.log','.jsonl','.xpi','.env','.pem')),n
        assert n.startswith(('assets/','runtime/python/','runtime/backend/','content/')) or n in ['manifest.json','bootstrap.js'],n
        if n.startswith('runtime/'): runtime+=z.getinfo(n).file_size
        data=z.read(n)
        if n=='runtime/python/Lib/site-packages/numpy/__config__.py':
            data=data.replace(b'C:/Users/runneradmin/AppData/Local/Temp/',b'CI/').replace(rb'C:\Users\runneradmin\AppData\Local\Temp',b'CI')
        if n.endswith(('.py','.js','.json','.txt','.xhtml','.css')):
            assert not re.search(rb'[A-Za-z]:[\\/](users|gptwork|deepseek)[\\/]|BEGIN [A-Z]+ PRIVATE KEY',data,re.I),n
        if n.startswith('runtime/backend/'):assert data==(src/n[8:]).read_bytes(),n
        if n.startswith(('content/','manifest.json','bootstrap.js')) and n!='content/bundle.js':
            assert data==(src/'plugin'/n).read_bytes(),n
    assert 'assets/gate.json' in names and 'assets/w2.npy' in names
    assert b'__ENTRIES__' not in z.read('content/bundle.js')
    print('PASS',sha,len(names),'entries',runtime,'runtime bytes')

