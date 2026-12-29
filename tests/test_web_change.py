import importlib.util
import json
import os
import pathlib
import tempfile
import unittest
root = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('web_change', root / 'scripts/web-change.py')
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)
PAGE = ''.join(f'<i id="{x}"></i>' for x in w.NEEDED_IDS) + ''.join(
    f'<link href="{n}?v=1">' if n.endswith('css') else f'<script src="{n}?v=1"></script>'
    for n in ('styles.css', 'hero.css', 'customization-core.js', 'gallery.js', 'catalog.js', 'theme.js')) + ' ' * 100


class WebChangeTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        os.mkdir(self.path('web'))
        self.files = {n: ('/* original */' * 20).encode() for n in w.SITE_FILES}
        self.files['index.html'] = PAGE.encode()
        for name, data in self.files.items():
            self.write(name, data)
        self.write('.start.json', json.dumps({'version': 'none', 'release': {}, 'hashes': {n: w.digest(d) for n, d in self.files.items()}}).encode())
        w.request = lambda url, *a, **k: (200, PAGE.encode())

    def path(self, name):
        return os.path.join(self.folder.name, name)

    def write(self, name, data):
        with open(self.path(name), 'wb') as file:
            file.write(data)

    def errors(self):
        return ' '.join(w.compare(self.folder.name)[2])

    def test_a_correct_change_only_includes_what_changed(self):
        self.write('hero.css', b'.a{}')
        self.write('index.html', PAGE.replace('hero.css?v=1', 'hero.css?v=2').encode())
        changed, files, errors = w.compare(self.folder.name)
        self.assertEqual(errors, [])
        self.assertEqual(sorted(changed), ['hero.css', 'index.html'])
        self.assertEqual(files['hero.css'], {'hash': w.digest(b'.a{}'), 'size': 4})

    def test_a_changed_style_needs_a_new_version_mark(self):
        self.write('hero.css', b'.a{}')
        self.assertIn('?v=', self.errors())

    def test_private_files_and_foreign_scripts_are_rejected(self):
        self.write('admin.js', b'x')
        self.assertIn('admin.js', self.errors())
        os.remove(self.path('admin.js'))
        for piece in ('<script src="https://otro.example/x.js"></script>', '<iframe src="x"></iframe>'):
            self.write('index.html', (PAGE + piece).encode())
            self.assertIn('no se permiten', self.errors())

    def test_the_catalog_cannot_be_broken_or_removed(self):
        self.write('index.html', PAGE.replace('id="products"', '').replace('catalog.js', 'otro.js').encode())
        self.assertIn('products', self.errors())
        self.assertIn('ya no carga catalog.js', self.errors())
        os.remove(self.path('theme.css'))
        self.assertIn('Falta theme.css', self.errors())

    def test_extra_files_must_be_used(self):
        self.write('web/banner.webp', b'RIFF')
        self.assertIn('ningún archivo lo usa', self.errors())
        self.write('index.html', (PAGE + '<img src="web/banner.webp">').encode())
        self.assertEqual(self.errors(), '')

    def test_finished_requests_are_refused(self):
        w_get, w.kv_get = w.kv_get, lambda key: json.dumps({'status': 'cancelled'}).encode()
        self.addCleanup(setattr, w, 'kv_get', w_get)
        with self.assertRaises(SystemExit):
            w.load_change('a' * 32)


if __name__ == '__main__':
    unittest.main()
