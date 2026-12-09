from pathlib import Path
from html.parser import HTMLParser
import json
import re
import tempfile
import unittest

from scripts.content import Vault, read_note
from scripts.build import ROOT, build, validate_output
from scripts import render_blog, render_game


class MediaTags(HTMLParser):
    def __init__(self, body):
        super().__init__()
        self.media = []
        self.feed(body)

    def handle_starttag(self, tag, attrs):
        if tag in ('audio', 'video'):
            self.media.append((tag, dict(attrs)))


class ContentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'content'
        self.output = Path(self.temp.name) / 'site'
        for section in ('blog', 'game'):
            (self.root / section).mkdir(parents=True)
        self.output.mkdir()

    def note(self, name='中文标题.md', section='blog', body='## 实验结果\n\n正文', **fields):
        meta = dict(title='中文标题', slug='example', date='2026-11-17', category='手记' if section == 'game' else '研究手记', summary='摘要', draft=False)
        meta.update(fields)
        path = self.root / section / name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_text('---\n' + '\n'.join(f'{key}: {json.dumps(value, ensure_ascii=False)}' for key, value in meta.items()) + '\n---\n\n' + body)
        return path

    def test_chinese_filename_wiki_assets_and_code_examples(self):
        self.note()
        asset = self.root / 'blog' / '图像.png'
        asset.write_bytes(b'test image')
        self.note('链接.md', section='game', slug='links', body='[[blog/中文标题#实验结果|查看结果]]\n\n![[图像.png|320]]\n\n`[[不存在]]`\n\n```text\n[[不存在]]\n```')
        vault = Vault(self.root, self.output).prepare()
        body = vault.articles('game')[0]['body']
        self.assertIn('../blog/example.html#', body)
        self.assertIn('width="320"', body)
        self.assertIn('[[不存在]]', body)
        self.assertIn('%E5%9B%BE', body)
        self.assertEqual((self.output / 'media/blog/图像.png').read_bytes(), b'test image')

    def test_standard_markdown_relative_links_and_date(self):
        source = self.note()
        source.write_text(source.read_text().replace('"2026-11-17"', '2026-11-17'))
        self.note('另一个.md', slug='other', body='[继续](中文标题.md#实验结果)')
        notes = Vault(self.root, self.output).prepare().articles('blog')
        self.assertEqual(notes[0]['date'], '2026-11-17')
        self.assertIn('../blog/example.html#', notes[0]['body'])

    def test_wiki_media_preserves_code_and_copies_only_used_files(self):
        for section in ('blog', 'game'):
            source = self.note('媒体笔记/媒体笔记.md', section=section, body=(
                '## 演示\n\n播放器之前。\n\n'
                '![[媒体/音乐.MP3|音频 > "片段"]]\n\n'
                '![[媒体/演示.mp4#t=1,3|360]]\n\n播放器之后。\n\n'
                '`![[missing.mp3]]`\n\n```markdown\n![[missing.mp4]]\n```\n\n'
                '```html\n<img src="missing.wav">\n```'))
            folder = source.parent / '媒体'
            folder.mkdir()
            for name in ('音乐.MP3', '演示.mp4', 'unused.wav'):
                (folder / name).write_bytes(f'{section}/{name}'.encode())
            self.note('未完成.md', section=section, slug='draft', draft=True,
                      body='![[missing-draft.mp3]]')
        vault = Vault(self.root, self.output).prepare()
        for section in ('blog', 'game'):
            with self.subTest(section=section):
                note = vault.articles(section)[0]
                media = MediaTags(note['body']).media
                self.assertEqual([tag for tag, attrs in media], ['audio', 'video'])
                for tag, attrs in media:
                    self.assertIn('controls', attrs)
                    self.assertNotIn('autoplay', attrs)
                    self.assertEqual(attrs['preload'], 'none')
                    self.assertTrue(attrs['src'].startswith(f'../media/{section}/'))
                self.assertEqual(media[0][1]['aria-label'], '音频 > "片段"')
                self.assertIn('playsinline', media[1][1])
                self.assertEqual(media[1][1]['width'], '360')
                self.assertTrue(media[1][1]['src'].endswith('.mp4#t=1,3'))
                self.assertIn('播放器之前', note['body'])
                self.assertIn('播放器之后', note['body'])
                self.assertIn('missing.mp3', note['body'])
                self.assertIn('missing.mp4', note['body'])
                self.assertIn('missing.wav', note['body'])
                self.assertEqual(note['toc'].count('<a '), 1)
                copied = self.output / 'media' / section / '媒体笔记/媒体'
                self.assertEqual(sorted(p.name for p in copied.iterdir()), ['演示.mp4', '音乐.MP3'])
                for path in copied.iterdir():
                    self.assertEqual(path.read_bytes(), f'{section}/{path.name}'.encode())

    def test_markdown_media_supports_local_files_and_remote_direct_urls(self):
        source = self.note(body=(
            '![录音](媒体/录音%20片段.wav)\n\n'
            '![演示](https://example.com/DEMO.MP4?x=1&y=2#t=2)\n\n'
            '![图片](https://example.com/cover.png)\n\n'
            '[下载录音](媒体/录音%20片段.wav)'))
        (source.parent / '媒体').mkdir()
        (source.parent / '媒体/录音 片段.wav').write_bytes(b'audio')
        body = Vault(self.root, self.output).prepare().articles('blog')[0]['body']
        media = MediaTags(body).media
        self.assertEqual([tag for tag, attrs in media], ['audio', 'video'])
        self.assertIn('%20', media[0][1]['src'])
        self.assertEqual(media[1][1]['src'], 'https://example.com/DEMO.MP4?x=1&y=2#t=2')
        self.assertEqual(media[1][1]['aria-label'], 'DEMO.MP4')
        self.assertIn('<img src="https://example.com/cover.png"', body)
        self.assertIn('>下载录音</a>', body)

    def test_missing_or_ambiguous_media_blocks_build(self):
        source = self.note(body='![[演示.webm]]')
        with self.assertRaisesRegex(ValueError, 'missing local file'):
            Vault(self.root, self.output).prepare()
        for name in ('first', 'second'):
            folder = source.parent / name
            folder.mkdir()
            (folder / '演示.webm').write_bytes(b'video')
        with self.assertRaisesRegex(ValueError, 'ambiguous link'):
            Vault(self.root, self.output).prepare()

    def test_article_folders_keep_same_named_images_separate(self):
        first = self.note('第一篇/第一篇.md', slug='first', cover='配图/cover.png',
                          body='## 实验结果\n\n![封面](配图/cover.png)\n\n[继续](../第二篇/第二篇.md#实验结果)')
        second = self.note('第二篇/第二篇.md', slug='second', cover='配图/cover.png',
                           body='## 实验结果\n\n![[配图/cover.png|320]]\n\n[[第一篇#实验结果|上一篇]]')
        for note, contents in [(first, b'first image'), (second, b'second image')]:
            folder = note.parent / '配图'
            folder.mkdir()
            (folder / 'cover.png').write_bytes(contents)
            (folder / 'unused.png').write_bytes(b'unpublished attachment')
        notes = {note['slug']: note for note in Vault(self.root, self.output).prepare().articles('blog')}
        self.assertNotEqual(notes['first']['cover'], notes['second']['cover'])
        for slug, name, contents in [('first', '第一篇', b'first image'), ('second', '第二篇', b'second image')]:
            self.assertIn(notes[slug]['cover'], notes[slug]['body'])
            self.assertEqual((self.output / f'media/blog/{name}/配图/cover.png').read_bytes(), contents)
            self.assertFalse((self.output / f'media/blog/{name}/配图/unused.png').exists())
        self.assertIn('../blog/second.html#', notes['first']['body'])
        self.assertIn('../blog/first.html#', notes['second']['body'])
        self.assertIn('width="320"', notes['second']['body'])

    def test_drafts_are_opt_in_and_private_folder_is_not_scanned(self):
        path = self.note(draft=True)
        (self.root / 'blog' / 'drafts').mkdir()
        (self.root / 'blog/drafts/broken.md').write_text('not valid YAML')
        self.assertEqual(Vault(self.root, self.output).articles('blog'), [])
        path.write_text(path.read_text().replace('draft: true\n', ''))
        self.assertTrue(read_note(path)['draft'])
        self.assertEqual(Vault(self.root, self.output).prepare().articles('blog'), [])

    def test_link_to_draft_or_missing_note_fails(self):
        self.note(draft=True)
        link = self.note('链接.md', slug='links', body='[[中文标题]]')
        with self.assertRaisesRegex(ValueError, 'unpublished draft'):
            Vault(self.root, self.output).prepare()
        link.write_text(link.read_text().replace('[[中文标题]]', '[[不存在]]'))
        with self.assertRaisesRegex(ValueError, 'missing local file'):
            Vault(self.root, self.output).prepare()

    def test_duplicate_slug_and_quoted_boolean_fail(self):
        self.note()
        duplicate = self.note('重复.md')
        with self.assertRaisesRegex(ValueError, 'Duplicate slug'):
            Vault(self.root, self.output)
        duplicate.unlink()
        self.note(draft='false')
        with self.assertRaisesRegex(ValueError, 'without quotes'):
            Vault(self.root, self.output)

    def test_ambiguous_wiki_link_requires_path(self):
        self.note('a/重复.md')
        self.note('b/重复.md', slug='other')
        self.note('链接.md', section='game', slug='links', body='[[重复]]')
        with self.assertRaisesRegex(ValueError, 'ambiguous link'):
            Vault(self.root, self.output).prepare()

    def test_sidebars_follow_status_featured_and_standalone_records(self):
        project = self.note(section='game', category='项目', status='ongoing')
        self.note('成果.md', sidebar_only=True, featured=True, url='https://example.com', slug='project')
        vault = Vault(self.root, self.output).prepare()
        self.assertIn('正在做', vault.sidebar('game'))
        self.assertIn('https://example.com', vault.sidebar('blog'))
        self.assertEqual(vault.articles('blog'), [])
        project.write_text(project.read_text().replace('"ongoing"', '"done"'))
        vault = Vault(self.root, self.output).prepare()
        self.assertEqual(vault.sidebar('game'), '')
        self.assertEqual(len(vault.articles('game')), 1)

    def test_only_referenced_attachments_are_copied(self):
        self.note()
        (self.root / 'blog' / 'private.png').write_bytes(b'private')
        Vault(self.root, self.output).prepare()
        self.assertFalse((self.output / 'media').exists())

    def test_publication_appears_in_blog_metadata_and_search(self):
        self.note('会议论文.md', slug='conference-paper', pub='DemoConf 2026')
        self.note('期刊论文.md', slug='journal-paper', pub='Journal of Research & Systems · 12(3), 2025')
        self.note('普通笔记.md', slug='ordinary-note')
        posts = Vault(self.root, self.output).prepare().articles('blog')
        render_blog.write_site(posts, self.output / 'blog')
        index = (self.output / 'blog/index.html').read_text()
        self.assertIn('<span class="publication">DemoConf 2026</span>', index)
        self.assertIn('Journal of Research &amp; Systems · 12(3), 2025', index)
        self.assertIn('DemoConf 2026', (self.output / 'blog/conference-paper.html').read_text())
        self.assertNotIn('class="publication"', (self.output / 'blog/ordinary-note.html').read_text())
        search = json.loads((self.output / 'blog/search-index.json').read_text())['posts']
        self.assertTrue(any('democonf 2026' in entry['text'] for entry in search))
        self.assertTrue(any('journal of research & systems' in entry['text'] for entry in search))

    def test_publication_requires_text(self):
        self.note(pub={'conference': 'DemoConf'})
        with self.assertRaisesRegex(ValueError, 'pub must be text'):
            Vault(self.root, self.output)

    def test_heading_ids_duplicate_unicode_and_tables(self):
        self.note(body='## 结果\n\n## 结果\n\n| A | B |\n| --- | --- |\n| x | y |')
        note = Vault(self.root, self.output).prepare().articles('blog')[0]
        self.assertIn('id="结果-2"', note['body'])
        self.assertIn('<table>', note['body'])
        self.assertEqual(note['toc'].count('<a '), 2)

    def test_formulas_render_in_articles_but_not_in_code(self):
        self.note(body='Inline $x_t$ and literal `$z_t$`。\n\n$$\nx_t = 1\n$$')
        note = Vault(self.root, self.output).prepare().articles('blog')[0]
        self.assertEqual(note['body'].count('<math '), 2)
        self.assertIn('display="block"', note['body'])
        self.assertIn('display="inline"', note['body'])
        self.assertIn('$z_t$', note['body'])

    def test_pagination_and_search_include_all_bodies(self):
        self.note()
        base = Vault(self.root, self.output).prepare().articles('blog')[0]
        posts = [dict(base, slug=f'post-{i}', title=f'Title {i}', body=f'<h2 id="result">UniqueBody{i}</h2>', toc='<a href="#result">Result</a>') for i in range(25)]
        render_blog.write_site(posts, self.output / 'blog')
        render_game.write_site(posts, self.output / 'game')
        blog = self.output / 'blog'
        game = self.output / 'game'
        for file, count in [('index.html', 10), ('page-2.html', 10), ('page-3.html', 5)]:
            self.assertEqual((blog / file).read_text().count('class="post-row'), count)
        self.assertEqual((game / 'index.html').read_text().count('class="portal-post"'), 10)
        self.assertEqual(len(json.loads((game / 'data/all-3.json').read_text())['entries']), 5)
        self.assertIn('uniquebody24', (blog / 'search-index.json').read_text())
        self.assertIn('uniquebody24', (game / 'data/search-index.json').read_text())
        self.assertNotIn('uniquebody24', (blog / 'index.html').read_text().lower())


class BuildTests(unittest.TestCase):
    def setUp(self):
        (ROOT / '.build').mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=ROOT / '.build', prefix='test-')
        self.addCleanup(self.temp.cleanup)
        self.output = Path(self.temp.name) / 'site'
        self.content = Path(self.temp.name) / 'content'
        for section in ('blog', 'game'):
            folder = self.content / section
            folder.mkdir(parents=True)
            (folder / '测试.md').write_text('---\ntitle: Test\nslug: test\ndate: 2026-11-17\ndraft: false\n---\n\n## Result\n\nTest body.')
        (self.content / 'blog/项目.md').write_text('---\ntitle: Record\nslug: record\nfeatured: true\nsidebar_only: true\nurl: https://example.com\ndraft: false\n---\n')

    def test_clean_release_preserves_home_and_excludes_private_files(self):
        result = build(release=True, destination=self.output, content_root=self.content)
        self.assertEqual(result['html_pages'], 5)
        self.assertEqual(re.sub(r'\?v=[a-f0-9]{12}', '', (self.output / 'index.html').read_text()), (ROOT / 'index.html').read_text())
        files = [str(p.relative_to(self.output)) for p in self.output.rglob('*')]
        self.assertFalse(any('anthropic-serif-' in p or '.design-drafts' in p or p.endswith('.md') and 'OFL' not in p for p in files))
        self.assertFalse((self.output / 'blog/record.html').exists())
        self.assertEqual(result['font_mode'], 'petrona')
        for section in ('blog', 'game'):
            self.assertIn("'Petrona'", (self.output / section / 'typography.css').read_text())
            for name in ('petrona.ttf', 'petrona-italic.ttf', 'OFL-Petrona.txt'):
                self.assertTrue((self.output / section / 'assets/fonts' / name).is_file())
        self.assertNotIn('noindex', (self.output / 'blog/index.html').read_text())
        self.assertEqual(validate_output(self.output), 5)

    def test_both_sections_build_native_players_and_media_attachments(self):
        for section in ('blog', 'game'):
            folder = self.content / section
            with (folder / '测试.md').open('a') as article:
                article.write('\n\n![[媒体/录音.wav]]\n\n![[媒体/演示.mp4]]\n')
            (folder / '媒体').mkdir()
            (folder / '媒体/录音.wav').write_bytes(b'audio attachment')
            (folder / '媒体/演示.mp4').write_bytes(b'video attachment')
        build(release=True, destination=self.output, content_root=self.content)
        for section in ('blog', 'game'):
            body = (self.output / section / 'test.html').read_text()
            media = MediaTags(body).media
            self.assertEqual([tag for tag, attrs in media], ['audio', 'video'])
            for tag, attrs in media:
                self.assertIn('controls', attrs)
                self.assertNotIn('autoplay', attrs)
                self.assertEqual(attrs['preload'], 'none')
            self.assertEqual((self.output / 'media' / section / '媒体/录音.wav').read_bytes(), b'audio attachment')
            self.assertEqual((self.output / 'media' / section / '媒体/演示.mp4').read_bytes(), b'video attachment')
        self.assertEqual(validate_output(self.output), 5)

    def test_rebuild_removes_stale_output_and_bad_content_keeps_previous(self):
        build(release=True, destination=self.output, content_root=self.content)
        (self.output / 'obsolete.html').write_text('old generated article')
        build(release=True, destination=self.output, content_root=self.content)
        self.assertFalse((self.output / 'obsolete.html').exists())
        original = (self.output / 'index.html').read_bytes()
        content = Path(self.temp.name) / 'bad-content/blog'
        content.mkdir(parents=True)
        (content / 'bad.md').write_text('missing frontmatter')
        with self.assertRaises(ValueError):
            build(release=True, destination=self.output, content_root=content.parent)
        self.assertEqual((self.output / 'index.html').read_bytes(), original)

    def test_wont_replace_unrelated_directory(self):
        self.output.mkdir()
        (self.output / 'keep.txt').write_text('untouched')
        with self.assertRaisesRegex(ValueError, 'Refusing to replace'):
            build(destination=self.output)
        self.assertEqual((self.output / 'keep.txt').read_text(), 'untouched')

    def test_broken_anchor_blocks_release(self):
        build(release=True, destination=self.output, content_root=self.content)
        with (self.output / 'blog/index.html').open('a') as file:
            file.write('<a href="index.html#not-a-real-heading">Broken</a>')
        with self.assertRaisesRegex(ValueError, 'missing anchor'):
            validate_output(self.output)


if __name__ == '__main__':
    unittest.main()
