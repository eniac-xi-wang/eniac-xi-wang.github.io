"""Render the Game section, retaining its paginated listing and pixel interactions."""
from pathlib import Path
from html import escape, unescape
from string import Template
import json
import math
import re
import hashlib
import unicodedata

ROOT = Path(__file__).resolve().parents[1] / 'web' / 'game'
PAGE_SIZE = 10

def render_post(post):
    title = escape(post['title'])
    url = escape(f'{post["slug"]}.html', quote=True)
    cover = post.get('cover', '').strip()
    artwork = f'<a class="post-art-link" href="{url}" aria-label="{escape(post["title"], quote=True)}"><img class="post-art" src="{escape(cover, quote=True)}" alt="" loading="lazy" decoding="async"></a>' if cover else ''
    author = post.get('author', '').strip()
    summary = post.get('summary', '').strip()
    metadata = [f'<span>{escape(author)}</span>'] if author else []
    date = post.get('date', '').strip()
    if date:
        metadata.append(f'<time datetime="{escape(date, quote=True)}">{escape(date.replace("-", "."))}</time>')
    metadata.append(f'<span>{post["minutes"]} 分钟</span>')
    if post.get('demo'):
        metadata.append('<span>示例</span>')
    author_html = f'<p class="post-author">{"".join(metadata)}</p>'
    summary_html = f'<p class="post-summary">{escape(summary)}</p>' if summary else ''
    links = ''.join(f'<a href="{escape(link["url"], quote=True)}">{escape(link["label"])}</a>' for link in post.get('links', []) if link.get('url') and link.get('label'))
    links_html = f'<div class="post-links">{links}</div>' if links else ''
    attributes = f'data-post="{escape(post["slug"], quote=True)}" data-category="{escape(post["category"], quote=True)}"'
    return f'''<article class="portal-post" {attributes}><div class="post-layout">{artwork}<div class="post-copy"><h2 class="post-title"><a class="post-link" href="{url}">{title}</a></h2>{author_html}{summary_html}{links_html}</div></div></article>'''

def render_timeline(post):
    date = post.get('date', '').strip()
    date_html = f'<time datetime="{escape(date, quote=True)}">{escape(date.replace("-", "."))}</time>' if date else ''
    return f'<a class="timeline-item" data-post="{escape(post["slug"], quote=True)}" href="{escape(post["slug"], quote=True)}.html"><span class="timeline-title">{escape(post["title"])}</span>{date_html}</a>'


def write_site(posts, output, sidebar="", robots=""):
    output.mkdir(parents=True, exist_ok=True)
    footer = (ROOT / 'footer.template.html').read_text().strip()
    template = Template((ROOT / 'article.template.html').read_text())
    for i, post in enumerate(posts):
        next_url, next_title = 'index.html#notes', '返回文章列表'
        if len(posts) > 1:
            following = posts[(i + 1) % len(posts)]
            next_url, next_title = f'{following["slug"]}.html', following['title']
        page = template.substitute(ROBOTS=robots, TITLE=escape(post['title']), CATEGORY=escape(post['category']), MINUTES=post['minutes'], DESCRIPTION=escape(post['description']), BODY=post['body'], TOC=post['toc'], NEXT_URL=next_url, NEXT_TITLE=escape(next_title), FOOTER=footer)
        (output / f'{post["slug"]}.html').write_text(page)

    categories = ['随想', '手记', '项目']
    entries = [{'slug': post['slug'], 'category': post['category'], 'html': render_post(post), 'timeline': render_timeline(post)} for post in posts]
    search_index = []
    for i, post in enumerate(posts):
        text = ' '.join([post['title'], post.get('author', ''), post['category'], post.get('summary', ''), unescape(re.sub(r'<[^>]*>', ' ', post['body']))])
        text = re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', text).lower()).strip()
        search_index.append({'slug': post['slug'], 'category': post['category'], 'page': i // PAGE_SIZE + 1, 'text': text})

    def json_text(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

    revision = hashlib.sha256(json_text([entries, search_index]).encode()).hexdigest()[:12]
    data_dir = output / 'data'
    data_dir.mkdir(exist_ok=True)
    collections = [{'category': '', 'key': 'all', 'total': len(entries)}]
    collections += [{'category': category, 'key': f'category-{i}', 'total': sum(entry['category'] == category for entry in entries)} for i, category in enumerate(categories)]
    generated = {'search-index.json'}
    for collection in collections:
        selected = [entry for entry in entries if not collection['category'] or entry['category'] == collection['category']]
        for offset in range(0, max(1, len(selected)), PAGE_SIZE):
            name = f'{collection["key"]}-{offset // PAGE_SIZE + 1}.json'
            (data_dir / name).write_text(json_text({'entries': selected[offset:offset + PAGE_SIZE]}))
            generated.add(name)
    (data_dir / 'search-index.json').write_text(json_text(search_index))
    # Remove only obsolete generated pages when the article count shrinks.
    for path in data_dir.glob('*.json'):
        if re.fullmatch(r'(all|category-\d+)-\d+\.json', path.name) and path.name not in generated:
            path.unlink()
    config = json_text({'pageSize': PAGE_SIZE, 'revision': revision, 'collections': collections}).replace('<', '\\u003c')
    first_page = entries[:PAGE_SIZE]
    page_count = max(1, math.ceil(len(entries) / PAGE_SIZE))
    pagination = f'''<nav class="post-pagination" aria-label="文章分页"{' hidden' if page_count == 1 else ''}><button type="button" data-page-step="-1" disabled>← 上一页</button><span class="page-count">1 / {page_count}</span><button type="button" data-page-step="1"{' disabled' if page_count == 1 else ''}>下一页 →</button></nav>'''
    filters = '<button type="button" data-category="" aria-pressed="true">全部</button>'
    filters += ''.join(f'<button type="button" data-category="{escape(category, quote=True)}" aria-pressed="false">{escape(category)}</button>' for category in categories)
    index = Template((ROOT / 'index.template.html').read_text()).substitute(ROBOTS=robots, SIDEBAR=sidebar, POSTS='\n'.join(entry['html'] for entry in first_page), TIMELINE='\n'.join(entry['timeline'] for entry in first_page), FOOTER=footer, FILTERS=filters, CONFIG=config, PAGINATION=pagination)
    if not sidebar:
        index = index.replace('class="journal-layout"', 'class="journal-layout no-sidebar"')
    (output / 'index.html').write_text(index)
    return {'articles': len(posts), 'pages': page_count, 'page_size': PAGE_SIZE}
