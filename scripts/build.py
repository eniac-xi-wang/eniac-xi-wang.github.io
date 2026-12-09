"""Assemble and validate the entire static site, without publishing it."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
import json
import hashlib
import re
import shutil
import tempfile

from .content import Vault
from . import render_blog, render_game

ROOT = Path(__file__).resolve().parents[1]
MARKER = '.site-output.json'


class References(HTMLParser):
    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.urls, self.ids = [], set()
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            self.ids.add(attrs['id'])
        for field in ('src', 'href', 'poster', 'data-search-index'):
            if attrs.get(field):
                self.urls.append(attrs[field])


def validate_output(output):
    """Check HTML, styles and lazy-loaded listing fragments against the built tree."""
    output = output.resolve()
    pages = {p: References(p.read_text()) for p in output.rglob('*.html')}
    references = [(p, u) for p, doc in pages.items() for u in doc.urls]
    for p in output.rglob('*.css'):
        references.extend((p, m[1]) for m in re.finditer(r'url\([\"\']?([^\)\"\']+)[\"\']?\)', p.read_text()))
    def fragments(value, page):
        if isinstance(value, dict):
            for key, child in value.items():
                if key in ('html', 'timeline') and isinstance(child, str):
                    references.extend((page, u) for u in References(child).urls)
                else:
                    fragments(child, page)
        elif isinstance(value, list):
            for child in value:
                fragments(child, page)
    for p in output.rglob('*.json'):
        if p.name == MARKER:
            continue
        section = p.relative_to(output).parts[0]
        if section in ('game', 'blog'):
            fragments(json.loads(p.read_text()), output / section / 'index.html')
    errors = set()
    for source, url in references:
        parsed = urlsplit(url)
        if parsed.scheme or parsed.netloc:
            continue
        path = unquote(parsed.path)
        target = ((output / path.lstrip('/')) if path.startswith('/') else source.parent / path).resolve() if path else source
        if target.is_dir():
            target /= 'index.html'
        if output not in target.parents or not target.is_file():
            errors.add(f'{source.relative_to(output)}: missing {url}')
        elif parsed.fragment and target in pages and unquote(parsed.fragment) not in pages[target].ids:
            errors.add(f'{source.relative_to(output)}: missing anchor {url}')
    if errors:
        raise ValueError('\n'.join(sorted(errors)))
    return len(pages)


def copy_runtime(section, output):
    source, destination = ROOT / 'web' / section, output / section
    destination.mkdir(parents=True)
    for path in source.iterdir():
        if path.suffix in ('.css', '.js'):
            shutil.copy2(path, destination / path.name)
    if (source / 'assets').exists():
        shutil.copytree(source / 'assets', destination / 'assets', dirs_exist_ok=True)
    fonts = destination / 'assets' / 'fonts'
    fonts.mkdir(parents=True, exist_ok=True)
    selected = ['source-han-serif-cn-vf.woff2', 'OFL-Source-Han-Serif.txt', 'petrona.ttf', 'petrona-italic.ttf', 'OFL-Petrona.txt']
    selected += (['pixelify-sans-variable.ttf', 'fusion-pixel-12px-zh-hans.woff2', 'manrope.ttf',
                  'OFL-Pixelify-Sans.txt', 'OFL-Fusion-Pixel.txt', 'OFL-Manrope.txt']
                 if section == 'game' else ['ibm-plex-mono.woff2', 'OFL-IBM-Plex.txt'])
    for name in selected:
        shutil.copy2(ROOT / 'web' / 'fonts' / name, fonts / name)


def version_assets(output):
    # Content hashes keep a newly built theme from reusing yesterday's cached files.
    for page in output.rglob('*.html'):
        def version(match):
            prefix, url, suffix = match.groups()
            parsed = urlsplit(url)
            if parsed.scheme or parsed.netloc or not parsed.path.endswith(('.css', '.js')):
                return match.group()
            asset = (page.parent / unquote(parsed.path)).resolve()
            if not asset.is_file() or output.resolve() not in asset.parents:
                return match.group()
            digest = hashlib.sha256(asset.read_bytes()).hexdigest()[:12]
            return f'{prefix}{parsed.path}?v={digest}{suffix}'
        page.write_text(re.sub(r'((?:src|href)=")([^"<>]+)(")', version, page.read_text()))


def assemble(output, release=False, content_root=None):
    for name in ('index.html', 'stylesheet.css'):
        shutil.copy2(ROOT / name, output / name)
    for name in ('images', 'data'):
        shutil.copytree(ROOT / name, output / name, ignore=shutil.ignore_patterns('.DS_Store'))
    if (ROOT / 'CNAME').is_file():
        shutil.copy2(ROOT / 'CNAME', output / 'CNAME')
    (output / '.nojekyll').touch()
    vault = Vault(content_root or ROOT / 'content', output).prepare()
    result = {'font_mode': 'petrona'}
    robots = '' if release else '<meta name="robots" content="noindex, nofollow">'
    for section, renderer in [('game', render_game), ('blog', render_blog)]:
        copy_runtime(section, output)
        sidebar = vault.sidebar(section)
        result[section] = renderer.write_site(vault.articles(section), output / section, sidebar=sidebar, robots=robots)
        if not sidebar:
            path = output / section / ('academic.css' if section == 'blog' else 'listing.css')
            with path.open('a') as file:
                file.write('\n.index-layout { grid-template-columns: minmax(0, 1fr); }\n' if section == 'blog' else '\n.journal-layout.no-sidebar .article-column { grid-column: 1 / -1; }\n')
    version_assets(output)
    result['html_pages'] = validate_output(output)
    (output / MARKER).write_text(json.dumps(result, ensure_ascii=False, indent=2))
    return result


def build(release=False, destination=None, content_root=None):
    destination = Path(destination or ROOT / 'dist').resolve()
    if destination.exists() and not (destination / MARKER).is_file():
        raise ValueError(f'Refusing to replace a directory not generated by this builder: {destination}')
    workspace = ROOT / '.build'
    workspace.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='site-', dir=workspace) as temporary:
        staging = Path(temporary) / 'output'
        staging.mkdir()
        result = assemble(staging, release=release, content_root=content_root)
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists():
            backup = Path(temporary) / 'previous'
            destination.rename(backup)
            try:
                staging.rename(destination)
            except Exception:
                backup.rename(destination)
                raise
        else:
            staging.rename(destination)
    return result
