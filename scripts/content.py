"""Read the Markdown vault and resolve its public notes and attachments."""
from pathlib import Path
from html import escape, unescape
from html.parser import HTMLParser
from urllib.parse import urlsplit, urlunsplit, quote, unquote
import datetime
import json
import math
import re
import shutil
import subprocess
import unicodedata
from uuid import uuid4

YAML_READER = """require 'yaml'; require 'json'; require 'date'
value = YAML.safe_load(STDIN.read, permitted_classes: [Date, Time], aliases: false)
raise 'Frontmatter must be a mapping' unless value.is_a?(Hash)
puts JSON.generate(value)
"""


def outside_code(body, transform):
    parts = re.split(r'(^[ \t]*```[^\n]*\n.*?^[ \t]*```[^\n]*$|^[ \t]*~~~[^\n]*\n.*?^[ \t]*~~~[^\n]*$|`+[^`\n]*`+)', body, flags=re.M | re.S)
    return ''.join(part if i % 2 else transform(part) for i, part in enumerate(parts))


def nfc(value):
    return unicodedata.normalize('NFC', str(value))


def heading_id(value):
    return re.sub(r'[^\w\-]+', '-', nfc(value).lower()).strip('-') or 'section'


def read_note(path):
    text = path.read_text(encoding='utf-8-sig')
    match = re.match(r'\A---\s*\n(.*?)\n---\s*(?:\n|$)', text, re.S)
    if not match:
        raise ValueError(f'{path}: missing YAML frontmatter')
    result = subprocess.run(['ruby', '-e', YAML_READER], input=match[1], text=True,
                            encoding='utf-8', capture_output=True)
    if result.returncode:
        raise ValueError(f'{path}: invalid frontmatter: {result.stderr.strip()}')
    note = json.loads(result.stdout)
    for field, default in [('draft', True), ('featured', False), ('sidebar_only', False), ('demo', False)]:
        if not isinstance(note.get(field, default), bool):
            raise ValueError(f'{path}: {field} must be true or false, without quotes')
        note.setdefault(field, default)
    note.update(source=path, raw=text[match.end():].strip())
    return note


def parse_links(values):
    if not isinstance(values, list):
        raise ValueError('links must be a YAML list')
    links = []
    for value in values:
        if isinstance(value, dict) and value.get('label') and value.get('url'):
            links.append({'label': str(value['label']), 'url': str(value['url'])})
        elif isinstance(value, str) and (match := re.fullmatch(r'\[([^\]]+)\]\((.+)\)', value)):
            links.append({'label': match[1], 'url': match[2]})
        else:
            raise ValueError(f'Invalid link: {value!r}; use "[Label](URL)"')
    return links


class MediaEmbed(HTMLParser):
    """Turn an image-style media embed into a native, manually played control."""
    AUDIO = {'.mp3', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.flac', '.opus', '.3gp'}
    VIDEO = {'.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv'}

    def __init__(self, markup):
        super().__init__(convert_charrefs=True)
        self.markup = markup
        self.feed(markup)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        src = attrs.get('src') or ''
        path = Path(unquote(urlsplit(src).path))
        suffix = path.suffix.lower()
        media = 'audio' if suffix in self.AUDIO else 'video' if suffix in self.VIDEO else None
        if tag != 'img' or not media:
            return
        label = escape(attrs.get('alt') or path.name, quote=True)
        url = escape(src, quote=True)
        options = ' playsinline' if media == 'video' else ''
        width = attrs.get('width') or ''
        if media == 'video' and width.isascii() and width.isdigit() and int(width) > 0:
            options += f' width="{int(width)}" style="width:{int(width)}px"'
        self.markup = (f'<{media} class="embedded-media" controls preload="none"'
                       f'{options} src="{url}" aria-label="{label}">'
                       f'<a href="{url}">{label}</a></{media}>')


def render_media_embeds(body):
    # Both wiki embeds and Markdown embeds are images at this stage. Code is escaped.
    return re.sub(r'''<img\b(?:[^>"']|"[^"]*"|'[^']*')*>''',
                  lambda match: MediaEmbed(match[0]).markup, body, flags=re.I)


class Vault:
    def __init__(self, root, output):
        self.root, self.output = root.resolve(), output.resolve()
        self.notes = []
        for section in ('blog', 'game'):
            for path in sorted((root / section).rglob('*.md')):
                relative = path.relative_to(root / section)
                if any(p.startswith(('.', '_')) or p == 'drafts' for p in relative.parts):
                    continue
                note = read_note(path)
                note['section'] = section
                self.notes.append(note)
        self.routes = {}
        for note in self.notes:
            if note['draft']:
                continue
            self.validate(note)
            route = (note['section'], note['slug'])
            if route in self.routes:
                raise ValueError(f'Duplicate slug {route}: {note["source"]}')
            self.routes[route] = note
        self.files = [p for p in root.rglob('*') if p.is_file() and not any(
            x.startswith(('.', '_')) or x == 'drafts' for x in p.relative_to(root).parts)]

    def validate(self, note):
        source = note['source']
        if not isinstance(note.get('title'), str) or not note['title'].strip():
            raise ValueError(f'{source}: title is required')
        slug = note.get('slug', '')
        if not isinstance(slug, str) or not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
            raise ValueError(f'{source}: slug must contain lowercase ASCII letters, numbers and hyphens')
        if slug == 'index' or re.fullmatch(r'page-\d+', slug):
            raise ValueError(f'{source}: reserved slug {slug}')
        if not note['sidebar_only']:
            try:
                datetime.date.fromisoformat(str(note['date']))
            except (KeyError, ValueError):
                raise ValueError(f'{source}: date must be YYYY-MM-DD')
        for key, default in [('date', ''), ('author', 'Qinian Wang'), ('category', '研究手记' if note['section'] == 'blog' else '手记'), ('summary', ''), ('pub', ''), ('description', note.get('summary', ''))]:
            note.setdefault(key, default)
            if not isinstance(note[key], str):
                raise ValueError(f'{source}: {key} must be text')
        if note['section'] == 'game' and note['category'] not in ('随想', '手记', '项目'):
            raise ValueError(f'{source}: Game category must be 随想、手记 or 项目')
        if note.get('status') not in (None, 'ongoing', 'done'):
            raise ValueError(f'{source}: status must be ongoing or done')
        if not isinstance(note.get('sidebar_order', 100), (int, float)):
            raise ValueError(f'{source}: sidebar_order must be a number')
        if note['sidebar_only'] and not note.get('url'):
            raise ValueError(f'{source}: a sidebar-only record needs url')

    def find_file(self, note, target, note_only=False):
        target = unquote(target)
        candidates = [p['source'] for p in self.notes] if note_only else self.files
        for base in (note['source'].parent, self.root):
            wanted = nfc((base / target).resolve())
            matches = [p for p in candidates if nfc(p.resolve()) == wanted or
                       (note_only and not Path(target).suffix and nfc(p.resolve().with_suffix('')) == wanted)]
            if matches:
                return matches[0]
        wanted = nfc(target)
        matches = [p for p in candidates if nfc(p.name) == wanted or
                   (note_only and nfc(p.stem) == wanted)]
        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            raise ValueError(f'{note["source"]}: ambiguous link {target}')
        raise ValueError(f'{note["source"]}: missing local file {target}')

    def url(self, note, value, wiki=False, asset=False):
        parsed = urlsplit(value)
        if parsed.scheme or parsed.netloc:
            if parsed.scheme.lower() not in ('', 'https', 'http', 'mailto', 'tel'):
                raise ValueError(f'{note["source"]}: unsupported URL scheme in {value}')
            return value
        path = unquote(parsed.path)
        if not path:
            return value
        if path.startswith('/') or path.startswith('../media/'):
            return value
        is_note = path.lower().endswith('.md') or (wiki and not asset and not Path(path).suffix)
        if is_note:
            source = self.find_file(note, path, note_only=True)
            other = next(n for n in self.notes if n['source'] == source)
            if other['draft']:
                raise ValueError(f'{note["source"]}: link to unpublished draft {source.name}')
            dest = other.get('url') if other['sidebar_only'] else f'../{other["section"]}/{other["slug"]}.html'
            fragment = heading_id(unquote(parsed.fragment)) if parsed.fragment else ''
            return dest + ('#' + quote(fragment) if fragment else '')
        if not asset and (path.endswith('.html') or path.endswith('/')):
            return value
        source = self.find_file(note, path)
        if source.suffix.lower() in ('.md', '.html', '.js', '.py', '.yml', '.yaml'):
            raise ValueError(f'{note["source"]}: embed an image or attachment, not source code: {path}')
        relative = source.resolve().relative_to(self.root)
        destination = self.output / 'media' / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        if not destination.exists():
            shutil.copy2(source, destination)
        return urlunsplit(('', '', '../media/' + quote(relative.as_posix()), parsed.query, parsed.fragment))

    def wiki_links(self, note, body):
        def convert(match):
            embed, target, label = match[1], match[2], match[3]
            if embed and (target.endswith('.md') or not Path(target).suffix):
                raise ValueError(f'{note["source"]}: note transclusion ![[note]] is not supported')
            url = self.url(note, target, wiki=True, asset=bool(embed))
            if embed:
                alt = label if label and not label.isdigit() else ''
                width = f' width="{label}"' if label and label.isdigit() else ''
                return f'<img src="{escape(url, quote=True)}" alt="{escape(alt, quote=True)}"{width} loading="lazy">'
            label = label or target.split('#')[0]
            return f'[{label}]({url})'
        # Do not reinterpret examples in fenced or inline code.
        return outside_code(body, lambda part: re.sub(r'(!?)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]', convert, part))

    def prepare(self):
        for note in self.notes:
            if note['draft']:
                continue
            for key in ('links', 'sidebar_links'):
                note[key] = [dict(link, url=self.url(note, link['url'])) for link in parse_links(note.get(key, []))]
            if note.get('cover'):
                note['cover'] = self.url(note, note['cover'], asset=True)
            if note['sidebar_only']:
                continue
            body = note['raw']
            if body.startswith('# ' + note['title'] + '\n'):
                body = body.split('\n', 1)[1]
            body = self.wiki_links(note, body)
            rendered, note['toc'] = render_markdown(body)
            rendered = render_media_embeds(rendered)
            def attribute(match):
                name, delimiter, value = match[1], match[2], unescape(match[3])
                url = self.url(note, value, asset=name.lower() == 'src')
                return f'{name}={delimiter}{escape(url, quote=True)}{delimiter}'
            note['body'] = re.sub(r'\b(href|src)=([\"\'])(.*?)\2', attribute, rendered, flags=re.I)
            note['minutes'] = max(1, math.ceil(len(re.sub(r'<[^>]*>', '', body)) / 450))
        return self

    def articles(self, section):
        return sorted((n for n in self.notes if n['section'] == section and not n['draft'] and not n['sidebar_only']), key=lambda n: (n['date'], n['slug']), reverse=True)

    def sidebar(self, section):
        notes = [n for n in self.notes if n['section'] == section and not n['draft'] and
                 (n['featured'] if section == 'blog' else n['category'] == '项目' and n.get('status') == 'ongoing')]
        notes.sort(key=lambda n: (n.get('sidebar_order', 100), -int(n['date'].replace('-', '') or 0), n['slug']))
        if not notes:
            return ''
        rows = []
        for note in notes:
            title = escape(note.get('sidebar_title', note['title']))
            summary = escape(note.get('sidebar_summary', note['summary']))
            url = escape(self.url(note, note.get('sidebar_url', note.get('url', note['slug'] + '.html'))), quote=True)
            if section == 'blog':
                rows.append(f'<section><h3><a href="{url}" target="_blank" rel="noopener noreferrer">{title} <span aria-hidden="true">↗</span></a></h3><p>{summary}</p></section>')
            else:
                links = ''.join(f'<a href="{escape(link["url"], quote=True)}">{escape(link["label"])} <span aria-hidden="true">↗</span></a>' for link in (note['sidebar_links'] or note['links']))
                rows.append(f'<section class="sidebar-project"><a class="project-title" href="{url}">{title}</a><p class="project-description">{summary}</p><div class="project-links">{links}</div></section>')
        if section == 'blog':
            return '<aside class="research-sidebar" aria-label="Recent work"><h2>Recent work</h2>' + ''.join(rows) + '</aside>'
        return '<aside class="journal-sidebar" aria-label="正在做"><h2 class="sidebar-heading">正在做</h2>' + ''.join(rows) + '</aside>'
RUBY_RENDERER = r"""require 'rdoc'; require 'rdoc/markdown'; require 'rdoc/markup/to_html'
class BlogHTML < RDoc::Markup::ToHtml
  def parse_url(url)
    scheme, target, id = super
    # Leave local Markdown destinations intact for the vault's slug resolver.
    scheme = 'link' if scheme == 'http' && target.match?(%r{\A(?![\w+.-]+:|//)[^?#]+\.md(?:#|\z)}i)
    [scheme, target, id]
  end
end
options = RDoc::Options.new
options.pipe = true
options.output_decoration = false
puts BlogHTML.new(options).convert(RDoc::Markdown.parse(STDIN.read))
"""


def render_markdown(body):
    blocks = {}
    formulas = {}
    formula_prefix = 'MARKDOWNMATH' + uuid4().hex.upper()

    def keep_block(value):
        token = f'ACADEMICBLOCK{len(blocks)}END'
        blocks[token] = value
        return f'\n\n{token}\n\n'

    def keep_formula(match):
        from latex2mathml.converter import convert
        block = match['block'] is not None
        tex = (match['block'] if block else match['inline']).strip()
        tex = tex.replace(r'\begin{aligned}', r'\begin{array}{rl}').replace(r'\end{aligned}', r'\end{array}')
        markup = convert(tex, display='block' if block else 'inline')
        if block:
            return keep_block(f'<div class="display-math">{markup}</div>')
        token = f'{formula_prefix}{len(formulas)}END'
        formulas[token] = markup
        return token

    math_pattern = r'(?<!\\)\$\$(?P<block>.+?)(?<!\\)\$\$|(?<![\\$])\$(?![\s$])(?P<inline>(?:\\.|[^$\n])+?)(?<![\\\s])\$(?![\d$])'
    body = outside_code(body, lambda part: re.sub(math_pattern, keep_formula, part, flags=re.S))

    body = outside_code(body, lambda part: re.sub(r'<figure\b.*?</figure>|<img\b[^>]*>', lambda match: keep_block(match.group()), part, flags=re.S))

    def table(match):
        lines = match.group().strip().splitlines()
        cells = lambda line: [escape(cell.strip()) for cell in line.strip().strip('|').split('|')]
        head = ''.join(f'<th scope="col">{cell}</th>' for cell in cells(lines[0]))
        rows = ''.join('<tr>' + ''.join(f'<td>{cell}</td>' for cell in cells(line)) + '</tr>' for line in lines[2:])
        return keep_block(f'<table><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>')

    body = outside_code(body, lambda part: re.sub(r'^\|[^\n]+\|\s*\n\|[ |:\-]+\|\s*\n(?:\|[^\n]+\|(?:\n|$))+', table, part, flags=re.M))
    rendered = subprocess.run(['ruby', '-e', RUBY_RENDERER], input=body, text=True, encoding='utf-8', capture_output=True, check=True).stdout
    for token, block in blocks.items():
        rendered = rendered.replace(f'<p>{token}</p>', block)
    for token, markup in formulas.items():
        rendered = rendered.replace(token, markup)
    headings, used_ids = [], set()

    def heading(match):
        level, inner = match.group(1), match.group(2)
        label = unescape(re.sub(r'<[^>]*>', '', inner)).strip()
        base = heading_id(label)
        identifier, count = base, 2
        while identifier in used_ids:
            identifier = f'{base}-{count}'
            count += 1
        used_ids.add(identifier)
        headings.append(f'<a href="#{escape(identifier, quote=True)}" data-level="{level}">{escape(label)}</a>')
        return f'<h{level} id="{escape(identifier, quote=True)}">{inner}</h{level}>'

    rendered = re.sub(r'<h([23])\b[^>]*>(.*?)</h\1>', heading, rendered, flags=re.S)
    rendered = re.sub(r'(<table\b.*?</table>)', r'<div class="table-scroll" role="region" aria-label="Article table" tabindex="0">\1</div>', rendered, flags=re.S)
    return rendered, '\n'.join(headings)

