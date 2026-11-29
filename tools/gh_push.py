#!/usr/bin/env python3
"""Push the local HEAD to a GitHub branch over the REST API, uploading only the
paths that changed.

Why this exists (each line was a real failure, not a hypothetical):

* `git push` over https dies here with `GnuTLS recv error (-110)`.
* `/tmp/ghpush.py` SKIPS `.so`/`.png`, so a rebuilt `ui/libs/libjsapi_sixi.so`
  never reached the repo and CI kept shipping a stale native library.
* `/tmp/ghsnap.py` re-blobs EVERY tracked file with 8 concurrent workers; on this
  repo that is >100 uploads and GitHub's secondary rate limit answers with a
  spurious `Bad credentials (HTTP 401)` even though the token is fine.
* A ~4 MB base64 blob passed on STDIN to `gh api --input -` is mangled and the
  API replies `400 malformed request`; the payload must go through a file.

So: delta only, strictly serial, payload via file, transient errors retried.
The remote tree is compared through the tree API because the remote head is
usually NOT fetched into the local repo (earlier pushes went through REST).

Usage (from the repo root, after `git add -A && git commit`):
    python3 tools/gh_push.py <owner/repo> <branch> "<commit message>"

Requires `gh` to be logged in (`gh auth status`).
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import time

REPO, BRANCH, MSG = sys.argv[1], sys.argv[2], sys.argv[3]
TRANSIENT = ('401', '403', '429', '502', '503', '504', 'rate', 'timeout', 'timed out')


def gh(method, path, data=None, tries=6):
    last = ''
    for attempt in range(tries):
        if data is not None:
            fd, name = tempfile.mkstemp(suffix='.json')
            with os.fdopen(fd, 'wb') as fh:
                fh.write(json.dumps(data).encode())
            try:
                proc = subprocess.run(['gh', 'api', '--method', method, path, '--input', name],
                                      capture_output=True, text=True)
            finally:
                os.unlink(name)
        else:
            proc = subprocess.run(['gh', 'api', '--method', method, path],
                                   capture_output=True, text=True)
        if proc.returncode == 0:
            return json.loads(proc.stdout) if proc.stdout.strip() else {}
        last = proc.stderr.strip()
        if any(token in last for token in TRANSIENT):
            time.sleep(3 * (attempt + 1))
            continue
        break
    raise SystemExit('gh %s %s failed: %s' % (method, path, last[:400]))


def remote_tree():
    head = gh('GET', 'repos/%s/git/ref/heads/%s' % (REPO, BRANCH))['object']['sha']
    base = gh('GET', 'repos/%s/git/commits/%s' % (REPO, head))['tree']['sha']
    files = {}

    def walk(sha, prefix=''):
        for entry in gh('GET', 'repos/%s/git/trees/%s' % (REPO, sha))['tree']:
            if entry['type'] == 'tree':
                walk(entry['sha'], prefix + entry['path'] + '/')
            else:
                files[prefix + entry['path']] = entry['sha']
    walk(base)
    return head, base, files


def local_tree():
    out = subprocess.run(['git', 'ls-tree', '-r', 'HEAD'], capture_output=True, text=True, check=True).stdout
    files = {}
    for line in out.splitlines():
        meta, path = line.split('\t', 1)
        files[path] = meta.split()[2]
    return files


def main():
    head, base, remote = remote_tree()
    local = local_tree()
    changed = sorted(p for p in set(remote) | set(local) if remote.get(p) != local.get(p))
    print('remote %s, %d changed path(s)' % (head[:7], len(changed)))
    if not changed:
        print('nothing to push')
        return

    entries = []
    for rel in changed:
        if rel not in local:
            entries.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': None})
            print('  D', rel)
            continue
        data = subprocess.run(['git', 'cat-file', 'blob', 'HEAD:%s' % rel],
                              capture_output=True, check=True).stdout
        mode = subprocess.run(['git', 'ls-files', '-s', rel], capture_output=True, text=True).stdout.split()[0]
        sha = gh('POST', 'repos/%s/git/blobs' % REPO,
                 {'content': base64.b64encode(data).decode(), 'encoding': 'base64'})['sha']
        entries.append({'path': rel, 'mode': mode, 'type': 'blob', 'sha': sha})
        print('  %s %s (%d B)' % ('A' if rel not in remote else 'M', rel, len(data)), flush=True)

    tree = gh('POST', 'repos/%s/git/trees' % REPO, {'base_tree': base, 'tree': entries})['sha']
    commit = gh('POST', 'repos/%s/git/commits' % REPO, {'message': MSG, 'tree': tree, 'parents': [head]})
    gh('PATCH', 'repos/%s/git/refs/heads/%s' % (REPO, BRANCH), {'sha': commit['sha'], 'force': False})
    print('pushed %s -> %s' % (commit['sha'][:7], BRANCH))


if __name__ == '__main__':
    main()
