import importlib.util
import io
import json
import pathlib
import subprocess
import unittest
from PIL import Image
root = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('publisher', root / 'scripts/publish-catalog-photos.py')
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
device = {'manufacturer': 'Samsung', 'model': 'Samsung S23 Ultra', 'capacity': '256 GB', 'color': 'Verde', 'condition': 'Seminuevo', 'grade': '',
          'battery': '100%', 'observations': ['Desgaste visible', 'Aviso de batería'], 'cycles': None, 'box': None, 'ram': '', 'sourceInitials': ['T', 'S'], 'available': True}


def file(mode='RGBA', size=(900, 900), box=(360, 300, 540, 610), form='PNG'):
    image = Image.new(mode, size, (255, 255, 255, 0) if mode == 'RGBA' else (255, 255, 255))
    image.paste((20, 60, 40, 255)[:len(image.getbands())], box)
    out = io.BytesIO()
    image.save(out, form)
    return out.getvalue()


class PublishPhotosTests(unittest.TestCase):
    def test_device_key_matches_the_catalog(self):
        code = "require('./catalogo/customization-core.js').key(JSON.parse(process.argv[1])).then(k=>process.stdout.write(k))"
        expected = subprocess.run(['node', '-e', code, json.dumps(device)], cwd=root, capture_output=True, text=True, check=True).stdout
        self.assertEqual(p.device_key(device), expected)

    def test_only_visible_devices_without_any_photo_are_pending(self):
        key, name = p.device_key(device), 'Samsung S23 Ultra|Verde'
        self.assertEqual(p.missing([device], {}, {}, {}), {name: 1})
        self.assertEqual(p.missing([device], {key: {'images': [{}]}}, {}, {}), {})
        self.assertEqual(p.missing([device], {key: {'images': []}}, {key: {'status': 'reserved'}}, {}), {name: 1})
        self.assertEqual(p.missing([device], {}, {key: {'status': 'hidden'}}, {}), {})
        self.assertEqual(p.missing([device], {}, {}, {name: {}}), {})

    def test_wide_margins_are_cropped_and_tight_photos_are_kept(self):
        item, name, _ = p.photo(file(), 'Samsung S23 Ultra', 'Verde', 0)
        self.assertEqual(item['framing'], {'x': 352, 'y': 292, 'width': 196, 'height': 326})
        self.assertRegex('assets/products/' + name, r'^assets/products/auto-samsung-s23-ultra-verde-0-[0-9a-f]{10}\.png$')
        self.assertIn('framing', p.photo(file('RGB', form='JPEG'), 'A', 'B', 0)[0])
        self.assertNotIn('framing', p.photo(file(box=(200, 20, 700, 880)), 'A', 'B', 0)[0])

    def test_small_or_empty_files_are_rejected(self):
        with self.assertRaises(ValueError):
            p.photo(file(size=(200, 200), box=(10, 10, 100, 190)), 'A', 'B', 0)
        with self.assertRaises(ValueError):
            p.photo(file(box=(0, 0, 0, 0)), 'A', 'B', 0)

    def test_never_replaces_or_guesses(self):
        for name, images, pending in (('A|B', {'A|B': {}}, {'A|B': 1}), ('A|B', {}, {}), ('A|Color por confirmar', {}, {'A|Color por confirmar': 1})):
            with self.assertRaises(SystemExit):
                p.need(name, images, pending)
        p.need('A|B', {}, {'A|B': 1})

    def test_repository_photos_keep_their_origin_and_reviewed_crop(self):
        data = file()
        entry = {'model': 'A', 'color': 'B', 'path': 'x.png', 'sha256': p.hashlib.sha256(data).hexdigest(), 'sourceImage': 'https://www.apple.com/x', 'framing': {'x': 1, 'y': 2, 'width': 3, 'height': 4}}
        original, p.git = p.git, lambda path: data
        try:
            files = p.from_repo('A|B', {**entry, 'gallery': [{**entry, 'label': 'Reverso'}]})
            self.assertEqual([f[0]['framing'] for f in files], [entry['framing']] * 2)
            self.assertEqual((files[0][0]['sourceImage'], files[1][0]['label']), ('https://www.apple.com/x', 'Reverso'))
            self.assertNotIn('gallery', files[0][0])
            with self.assertRaises(ValueError):
                p.from_repo('A|B', {**entry, 'sha256': '0' * 64})
        finally:
            p.git = original

    def test_only_official_hosts(self):
        self.assertTrue(p.allowed('https://images.samsung.com/a.png', p.OFFICIAL))
        for url in ('http://images.samsung.com/a.png', 'https://images.samsung.com.example.com/a', 'https://x@images.samsung.com/a', 'https://example.com/a'):
            self.assertFalse(p.allowed(url, p.OFFICIAL))


if __name__ == '__main__':
    unittest.main()
