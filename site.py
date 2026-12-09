#!/usr/bin/env python3
"""Build and preview the homepage, Blog and Game Blog together."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import subprocess
import sys
import threading
import time

from scripts.build import ROOT, build


def fingerprint():
    paths = [ROOT / 'index.html', ROOT / 'stylesheet.css', ROOT / 'site.py', ROOT / 'CNAME']
    for folder in ('content', 'web', 'scripts', 'images', 'data', '.local-assets'):
        paths.extend(p for p in (ROOT / folder).rglob('*') if p.is_file()
                     and not any(part.startswith('.') or part in ('__pycache__', 'drafts')
                                 for part in p.relative_to(ROOT / folder).parts))
    return tuple(sorted((str(p), p.stat().st_mtime_ns, p.stat().st_size) for p in paths if p.exists()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=('build', 'check', 'preview'), nargs='?', default='build')
    parser.add_argument('--release', action='store_true', help='Build for publishing and allow indexing')
    parser.add_argument('--port', type=int, default=8766)
    parser.add_argument('--no-watch', action='store_true')
    args = parser.parse_args()
    try:
        result = build(release=args.release)
    except (ValueError, OSError) as error:
        parser.exit(1, f'Build failed: {error}\n')
    print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
    if args.command != 'preview':
        return
    server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(SimpleHTTPRequestHandler, directory=str(ROOT / 'dist')))
    stop = threading.Event()

    def watch():
        previous = fingerprint()
        while not stop.wait(1):
            current = fingerprint()
            if current == previous:
                continue
            previous = current
            time.sleep(.3)
            try:
                subprocess.run([sys.executable, str(ROOT / 'site.py'), 'build'] + (['--release'] if args.release else []), check=True, capture_output=True, text=True)
                print('Rebuilt. Refresh the browser to see your changes.', flush=True)
            except Exception as error:
                print(f'Build failed; keeping the previous preview: {getattr(error, "stderr", None) or error}', flush=True)
    if not args.no_watch:
        threading.Thread(target=watch, daemon=True).start()
    print(f'Preview: http://127.0.0.1:{args.port}/ (Ctrl+C to stop)', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        server.server_close()


if __name__ == '__main__':
    # Allow a project-local pip install without changing the system Python.
    local_packages = ROOT / '.build' / 'python'
    if local_packages.is_dir():
        sys.path.append(str(local_packages))
    main()
