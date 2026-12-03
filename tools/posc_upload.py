#!/usr/bin/env python3
"""Upload an .amr to the POSC developer store (store.posc.net).

Contract taken from `/dev/js/publish-grid.js`: a multipart POST to
`/api/pstore/dev/packages` carrying the bundle plus its metadata, where
`description` is the per-version changelog shown on the store page and
`requested_abis` is the runtime matrix (`glibc-x` = X 系列 dictionaries).

Usage:
  posc_upload.py <file.amr> <version> <changelog> [--sdesc TEXT] [--icon FILE]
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
APP_NAME = 'A 网易云音乐'
CATEGORY = '娱乐'
SDESC = (
    '网易云音乐独立客户端，直接连接网易官方接口，登录、歌单、搜索、私人FM 全部可用。\n'

    '\n'

    '· 逐字歌词：支持官方逐字歌词，每个字按时间点亮，可切换整行 / 逐字两种模式\n'

    '· 三档动效：细腻 / 流畅 / 省电，按设备性能自选，都保留动画\n'

    '· 完整曲库入口：每日推荐、推荐歌单、歌单详情、专辑、歌手、搜索（歌曲 / 歌手 / 专辑）、私人FM\n'

    '· 本地音乐：自动归类到 歌曲 / 歌手 / 专辑，封面与作品信息从元数据读取\n'

    '· 下载管理：实时进度与速度，支持歌单批量下载\n'

    '· 蓝牙播放：连上耳机自动切换输出，断开自动暂停\n'

    '\n'

    '需要联网与网易云账号（扫码登录）。暂不适配 space 系列设备。\n'

    '\n'
    '反馈 QQ 群：768030535'
)
ABIS = ['glibc-x']


def token():
    try:
        tok = open('/tmp/posc_token').read().strip()
        if tok:
            return tok
    except OSError:
        pass
    sys.exit('missing /tmp/posc_token - run posc_login.py first')


def multipart(fields, files):
    boundary = '----posc' + uuid.uuid4().hex
    out = []
    for key, value in fields.items():
        out.append(('--' + boundary + '\r\n'
                    'Content-Disposition: form-data; name="%s"\r\n\r\n' % key).encode())
        out.append(str(value).encode() + b'\r\n')
    for key, path in files.items():
        ctype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
        out.append(('--%s\r\nContent-Disposition: form-data; name="%s"; filename="%s"\r\n'
                    'Content-Type: %s\r\n\r\n'
                    % (boundary, key, os.path.basename(path), ctype)).encode())
        with open(path, 'rb') as fh:
            out.append(fh.read())
        out.append(b'\r\n')
    out.append(('--' + boundary + '--\r\n').encode())
    return b''.join(out), 'multipart/form-data; boundary=' + boundary


def main():
    path, version, changelog = sys.argv[1], sys.argv[2], sys.argv[3]
    sdesc, icon, models = SDESC, None, None
    args = sys.argv[4:]
    while args:
        flag = args.pop(0)
        if flag == '--sdesc':
            sdesc = args.pop(0)
        elif flag == '--icon':
            icon = args.pop(0)
        elif flag == '--models':
            models = json.loads(args.pop(0))

    fields = {
        'appid': APPID,
        'app_name': APP_NAME,
        'version': version,
        'description': changelog,
        'category': CATEGORY,
        'software_description': sdesc,
        'has_iap': 'false',
        'requested_abis': json.dumps(ABIS),
        'requested_models': json.dumps(models or []),
    }
    files = {'file': path}
    if icon:
        files['icon'] = icon

    body, ctype = multipart(fields, files)
    req = urllib.request.Request(BASE + '/api/pstore/dev/packages', data=body, method='POST')
    req.add_header('Content-Type', ctype)
    req.add_header('Authorization', 'Bearer ' + token())
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            print('HTTP', r.status)
            print(r.read().decode()[:600])
    except urllib.error.HTTPError as e:
        print('HTTP', e.code)
        print(e.read().decode()[:600])


main()
