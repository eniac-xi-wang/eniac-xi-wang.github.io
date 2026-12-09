"""Build static Academic pages and a separately loaded full-text search index."""
from pathlib import Path
from html import escape, unescape
from string import Template
import hashlib
import json
import math
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[1] / 'web' / 'blog'
PAGE_SIZE = 10
CATEGORY_LABELS = {'论文阅读': 'Reading notes', '研究手记': 'Research notes', '实验记录': 'Experiments'}

def metadata(post, include_demo=False):
    items = [f'<span>{escape(post["author"])}</span>']
    if pub := post.get('pub', '').strip():
        items.append(f'<span class="publication">{escape(pub)}</span>')
    items.extend([f'<time datetime="{escape(post["date"], quote=True)}">{escape(post["date"].replace("-", "."))}</time>', f'<span>{post["minutes"]} min read</span>'])
    if include_demo and post.get('demo'):
        items.append('<span>Sample</span>')
    return ''.join(items)


def resource_links(post):
    links = ''.join(f'<a href="{escape(link["url"], quote=True)}" target="_blank" rel="noopener noreferrer">{escape(link["label"])} <span aria-hidden="true">↗</span></a>' for link in post.get('links', []))
    return f'<div class="resource-links" lang="en">{links}</div>' if links else ''


def header(back, label):
    return Template((ROOT / 'header.template.html').read_text()).substitute(BACK_URL=back, BACK_LABEL=label)


def render_post(post):
    url = escape(f'{post["slug"]}.html', quote=True)
    cover = post.get('cover')
    artwork = f'<a class="post-figure" href="{url}" tabindex="-1" aria-hidden="true"><img src="{escape(cover, quote=True)}" alt="" loading="lazy" decoding="async"></a>' if cover else ''
    return f'''<article class="post-row{' has-figure' if cover else ''}">
      <div class="post-copy"><h2><a href="{url}">{escape(post['title'])}</a></h2><p class="post-summary">{escape(post['summary'])}</p><div class="article-meta" lang="en">{metadata(post, True)}</div>{resource_links(post)}</div>{artwork}
    </article>'''


def page_url(page):
    return 'index.html' if page == 1 else f'page-{page}.html'


def pagination(page, pages):
    if pages <= 1:
        return ''
    previous = f'<a href="{page_url(page - 1)}" rel="prev">← Previous</a>' if page > 1 else '<span class="pagination-disabled" aria-disabled="true">← Previous</span>'
    following = f'<a href="{page_url(page + 1)}" rel="next">Next →</a>' if page < pages else '<span class="pagination-disabled" aria-disabled="true">Next →</span>'
    return f'{previous}<span aria-current="page" aria-label="Page {page} of {pages}">{page} / {pages}</span>{following}'


def write_site(posts, output, sidebar="", robots="", page_size=PAGE_SIZE):
    assert isinstance(page_size, int) and page_size > 0
    output.mkdir(parents=True, exist_ok=True)
    footer = (ROOT / 'footer.template.html').read_text()
    template = Template((ROOT / 'article.template.html').read_text())
    for i, post in enumerate(posts):
        following = posts[i + 1] if i + 1 < len(posts) else None
        next_link = f'<nav class="next-article" aria-label="Continue reading"><span lang="en">Next article</span><a href="{following["slug"]}.html">{escape(following["title"])} <span aria-hidden="true">→</span></a></nav>' if following else '<nav class="next-article" aria-label="Back to articles" lang="en"><a href="index.html">← All articles</a></nav>'
        page = template.substitute(ROBOTS=robots, TITLE=escape(post['title']), CATEGORY=escape(CATEGORY_LABELS.get(post['category'], post['category'])), DEMO='<span>· Sample</span>' if post.get('demo') else '', SUMMARY=escape(post['summary']), META=metadata(post), LINKS=resource_links(post), BODY=post['body'], TOC=post['toc'], NEXT=next_link, HEADER=header('index.html', 'Back to articles'), FOOTER=footer)
        (output / f'{post["slug"]}.html').write_text(page)

    rows = [render_post(post) for post in posts]
    search = []
    for post, row in zip(posts, rows):
        body = unescape(re.sub(r'<[^>]*>', ' ', post['body']))
        text = ' '.join([post['title'], post['author'], post.get('pub', ''), post['category'], CATEGORY_LABELS.get(post['category'], ''), post['summary'], body])
        text = ' '.join(unicodedata.normalize('NFKC', text).lower().split())
        search.append({'text': text, 'html': row})
    search_json = json.dumps({'pageSize': page_size, 'posts': search}, ensure_ascii=False, separators=(',', ':'))
    version = hashlib.sha256(search_json.encode()).hexdigest()[:12]
    (output / 'search-index.json').write_text(search_json)

    page_count = max(1, math.ceil(len(posts) / page_size))
    index_template = Template((ROOT / 'index.template.html').read_text())
    generated = []
    for number in range(1, page_count + 1):
        start = (number - 1) * page_size
        page = index_template.substitute(ROBOTS=robots, SIDEBAR=sidebar, HEADER=header('../', 'Back to homepage'), POSTS='\n'.join(rows[start:start + page_size]), FOOTER=footer, PAGE_TITLE='' if number == 1 else f' · Page {number}', PAGINATION=pagination(number, page_count), PAGINATION_HIDDEN='hidden' if page_count == 1 else '', PAGE_NUMBER=number, SEARCH_INDEX=f'search-index.json?v={version}', EMPTY_HIDDEN='hidden' if posts else '')
        filename = page_url(number)
        (output / filename).write_text(page)
        generated.append(filename)

    manifest = output / '.pagination-manifest.json'
    if manifest.exists():
        for stale in set(json.loads(manifest.read_text())) - set(generated):
            if re.fullmatch(r'page-[0-9]+\.html', stale):
                (output / stale).unlink(missing_ok=True)
    manifest.write_text(json.dumps(generated))
    return {'articles': len(posts), 'pages': page_count, 'page_size': page_size, 'index_bytes': (output / 'index.html').stat().st_size, 'search_bytes': len(search_json.encode())}

