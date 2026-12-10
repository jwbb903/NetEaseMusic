#!/usr/bin/env python3
"""Publish the NetEaseMusic multi-toolchain release to the PStore developer
console, one package per ABI.

[2.1.29] PStore now wants `requested_abis` as a JSON array of ABI family ids
(`glibc-x`, `glibc-s`, `glibc-x5`, `uclibc-a`) and binds a package to the
models that share that ABI; the ABI is picked at upload time, since the
inspector cannot tell `glibc-s` from `glibc-x5` for an armv7 glibc build.
Contract read from `/console/assets/Home-*.js` (`Y.publish` / `js()`):
  POST /api/pstore/dev/packages  multipart
  appid app_name version description software_description category has_iap
  requested_abis (JSON) requested_models (JSON) [icon] file

Usage:
  posc_publish_multi.py <version> <changelog-file> [--dry-run] [--only abi,abi]
                        [--icon FILE] [--intro TEXT]
"""
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
import uuid

BASE = 'https://store.posc.net'
APPID = '8001749691786668'
APP_NAME = '网易云音乐'
CATEGORY = '娱乐'
TOKEN_FILE = '/tmp/posc_token'

# file suffix (after NetEaseMusic-<ver>-) → ABI family
TOOLCHAIN_TO_ABI = {
    'aarch64--glibc--stable-2018.11-1': 'glibc-x',
    'armv7-eabihf--glibc--stable-2018.11-1': 'glibc-s',
    # X5 / X6 are the Linaro toolchain (PSDD「多机型适配」: 32 位 glibc ·
    # Linaro 档 = 词典笔 X5 / X6). The 2024.02 buildroot toolchain is not a
    # documented device tier; its package was never published.
    'arm-unknown-linux-gnueabihf': 'glibc-x5',
    'armv7-eabihf--uclibc--bleeding-edge-2018.11-1': 'uclibc-a',
}
ABI_LABEL = {
    'glibc-x': 'X 系列 / P 系列 / X3 / SpaceX（aarch64 glibc）',
    'glibc-s': 'S6 / S7 系列（armv7 glibc 2018）',
    'glibc-x5': 'X5 / X6 系列（armv7 glibc, Linaro 工具链）',
    'uclibc-a': 'A7 / A6 Pro 系列（armv7 uclibc）',
}


def token():
    try:
        tok = open(TOKEN_FILE).read().strip()
        if tok:
            return tok
    except OSError:
        pass
    sys.exit('missing %s - run posc_login.py first' % TOKEN_FILE)


def multipart(fields, files):
    boundary = '----posc' + uuid.uuid4().hex
    out = []
    for key, value in fields.items():
        out.append(('--' + boundary + '\r\n'
                    'Content-Disposition: form-data; name="%s"\r\n\r\n' % key).encode())
        out.append(str(value).encode() + b'\r\n')
    for key, path in files:
        ctype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
        out.append(('--%s\r\nContent-Disposition: form-data; name="%s"; filename="%s"\r\n'
                    'Content-Type: %s\r\n\r\n'
                    % (boundary, key, os.path.basename(path), ctype)).encode())
        with open(path, 'rb') as fh:
            out.append(fh.read())
        out.append(b'\r\n')
    out.append(('--' + boundary + '--\r\n').encode())
    return b''.join(out), 'multipart/form-data; boundary=' + boundary


def post(path, fields, files):
    body, ctype = multipart(fields, files)
    req = urllib.request.Request(BASE + path, data=body, method='POST')
    req.add_header('Content-Type', ctype)
    req.add_header('Authorization', 'Bearer ' + token())
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.status, r.read().decode()[:800]
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:800]


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    version, changelog_file = args[0], args[1]
    args = args[2:]
    dry, only, icon, intro = False, None, None, ''
    while args:
        flag = args.pop(0)
        if flag == '--dry-run':
            dry = True
        elif flag == '--only':
            only = set(args.pop(0).split(','))
        elif flag == '--icon':
            icon = args.pop(0)
        elif flag == '--intro':
            intro = args.pop(0)
    changelog = open(changelog_file, encoding='utf-8').read().strip()
    if not intro:
        intro = open(os.path.join(os.path.dirname(__file__), 'posc_intro.txt'), encoding='utf-8').read().strip()

    results = []
    for toolchain, abi in TOOLCHAIN_TO_ABI.items():
        if only and abi not in only:
            continue
        path = os.path.join(os.environ.get('AMR_DIR', '/tmp/a229'), 'NetEaseMusic-%s-%s.amr' % (version, toolchain))
        if not os.path.isfile(path):
            results.append((abi, 'MISSING ' + path))
            continue
        fields = {
            'appid': APPID,
            'app_name': APP_NAME,
            'version': version,
            'description': changelog,
            'software_description': intro,
            'category': CATEGORY,
            'has_iap': 'false',
            'requested_abis': json.dumps([abi]),
            'requested_models': json.dumps([]),
        }
        files = [('file', path)] + ([('icon', icon)] if icon else [])
        print('→ %s  (%s)  %s  %.0f KB' % (abi, ABI_LABEL[abi], os.path.basename(path), os.path.getsize(path) / 1024))
        if dry:
            results.append((abi, 'dry-run'))
            continue
        status, text = post('/api/pstore/dev/packages', fields, files)
        print('   HTTP', status, text[:300])
        results.append((abi, 'HTTP %s' % status))

    print()
    for abi, r in results:
        print('%-10s %s' % (abi, r))


if __name__ == '__main__':
    main()
