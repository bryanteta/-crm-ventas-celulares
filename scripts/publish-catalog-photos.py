"""Publica en lunivosv.com fotos de equipos que todavía no tienen.

Solo agrega: nunca reemplaza una foto publicada ni toca precios, inventario o las
fotos elegidas en el panel. Sin --apply no escribe nada. Las fotos quedan en KV
(img:<archivo> e img:manifest) y las entrega el Worker lunivo-share.

  python3 scripts/publish-catalog-photos.py status
  python3 scripts/publish-catalog-photos.py ready [--apply]
  python3 scripts/publish-catalog-photos.py add --model M --color C --official-color X \
      --page URL --image URL [--image URL ...] [--apply]
  python3 scripts/publish-catalog-photos.py undo --model M --color C [--apply]
"""
import argparse, hashlib, io, json, os, re, subprocess, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from PIL import Image, ImageChops

SITE = 'https://lunivosv.com/'
KV = 'https://api.cloudflare.com/client/v4/accounts/6fce55b9aa09296387398060737c9892/storage/kv/namespaces/7ed00824b2404dc483351253793291b1/values/'
REF = os.environ.get('LUNIVO_PHOTOS_REF', 'origin/main')
OFFICIAL = {'www.apple.com': 'Apple', 'store.storeimages.cdn-apple.com': 'Apple',
            'images.samsung.com': 'Samsung', 'api.samsungmobilepress.com': 'Samsung'}
PAGES = ('apple.com', 'samsung.com', 'samsungmobilepress.com')
TYPES = {'JPEG': 'jpg', 'PNG': 'png', 'WEBP': 'webp'}
MAX_BYTES, MAX_PHOTOS = 8 * 1024 * 1024, 8
UNKNOWN = 'Color por confirmar'


def slug(text):
    plain = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', plain).strip('-')


def device_key(p):
    """Same result as key() in catalogo/customization-core.js."""
    dump = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    order = lambda v: sorted(v or [], key=lambda s: s.encode('utf-16-be'))
    parts = [p.get('manufacturer'), p.get('model'), p.get('capacity'), p.get('color'), p.get('condition'), p.get('grade'),
             p.get('battery'), p.get('cycles'), p.get('sim') or 'Por confirmar', p.get('box'), p.get('ram') or '',
             order(p.get('observations')), order(p.get('sourceInitials'))]
    return hashlib.sha256(dump(parts).encode()).hexdigest()[:32]


def missing(products, overrides, listing, photos):
    """Visible devices without a photo of their own, grouped by model|color."""
    result = {}
    for p in products:
        key, name = device_key(p), p['model'] + '|' + p['color']
        if p.get('available') is False or listing.get(key, {}).get('status') == 'hidden':
            continue
        if overrides.get(key, {}).get('images') or name in photos:
            continue
        result[name] = result.get(name, 0) + 1
    return result


def framing(image):
    """Box around the phone, only when the file has wide empty margins."""
    width, height = image.size
    rgba = image.convert('RGBA')
    if rgba.getchannel('A').getextrema()[0] < 250:
        box = rgba.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox()
    else:
        rgb = rgba.convert('RGB')
        diff = ImageChops.difference(rgb, Image.new('RGB', rgb.size, rgb.getpixel((2, 2)))).convert('L')
        box = diff.point(lambda v: 255 if v > 12 else 0).getbbox()
    if not box:
        raise ValueError('La foto está vacía.')
    if box[3] - box[1] >= height * .85 or box[2] - box[0] >= width * .95:
        return None
    pad = max(2, round((box[3] - box[1]) * .025))
    x, y, right, bottom = max(0, box[0] - pad), max(0, box[1] - pad), min(width, box[2] + pad), min(height, box[3] + pad)
    return {'x': x, 'y': y, 'width': right - x, 'height': bottom - y}


def photo(data, model, color, index, **source):
    """Validate one file and describe it like the entries of product-images.json."""
    if len(data) > MAX_BYTES:
        raise ValueError('La foto pesa demasiado.')
    image = Image.open(io.BytesIO(data))
    image.load()
    if image.format not in TYPES:
        raise ValueError('Formato no permitido: ' + str(image.format))
    if min(image.size) < 300:
        raise ValueError('La foto es muy pequeña: %dx%d' % image.size)
    digest = hashlib.sha256(data).hexdigest()
    # The prefix matches the route /assets/products/auto-* of lunivo-share.
    name = 'auto-%s-%d-%s.%s' % (slug(model + ' ' + color), index, digest[:10], TYPES[image.format])
    item = {**source, 'model': model, 'color': color, 'path': 'assets/products/' + name, 'sha256': digest,
            'width': image.width, 'height': image.height}
    if 'framing' not in item:
        box = framing(image)
        if box:
            item['framing'] = box
    return item, name, data


def allowed(url, hosts):
    u = urllib.parse.urlsplit(url)
    return u.scheme == 'https' and not u.username and u.port in (None, 443) and u.hostname in hosts


def fetch(url, tries=3):
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read(MAX_BYTES + 1), response.geturl()
        except urllib.error.HTTPError as error:
            if error.code < 500 or attempt == tries - 1:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == tries - 1:
                raise
        time.sleep(2 * (attempt + 1))


def site(name):
    return json.loads(fetch(SITE + name)[0])


def kv(method, name, data=None):
    headers = {'Authorization': 'Bearer ' + os.environ.get('CLOUDFLARE_API_TOKEN', 'placeholder')}
    if data is not None:
        headers['Content-Type'] = 'application/octet-stream'
    request = urllib.request.Request(KV + urllib.parse.quote(name, safe=''), data, headers, method=method)
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def git(path):
    return subprocess.run(['git', 'show', REF + ':catalogo/' + path], capture_output=True, check=True).stdout


def web():
    images = site('product-images.json')['products']
    pending = missing(site('inventory.json')['products'], site('customizations.json')['overrides'],
                      site('listing.json')['items'], images)
    return images, pending


def write_manifest(change):
    raw = kv('GET', 'img:manifest')
    manifest = json.loads(raw)
    if manifest.get('version') != 1 or not isinstance(manifest.get('products'), dict):
        raise SystemExit('El manifiesto guardado no tiene el formato esperado; no se cambió nada.')
    change(manifest['products'])
    kv('PUT', 'img:manifest:previous', raw)
    kv('PUT', 'img:manifest', json.dumps(manifest, ensure_ascii=False).encode())


def publish(name, files, apply):
    main = {**files[0][0], 'gallery': [f[0] for f in files[1:]]}
    print(json.dumps({'equipo': name, 'fotos': [{'archivo': f[1], 'tamaño': [f[0]['width'], f[0]['height']],
                      'recorte': f[0].get('framing'), 'origen': f[0].get('sourceImage')} for f in files]}, ensure_ascii=False, indent=1))
    if not apply:
        print('Simulación: no se publicó nada. Repite con --apply.')
        return
    for _, file, data in files:
        kv('PUT', 'img:' + file, data)

    def change(products):
        if name in products:
            raise SystemExit(name + ' ya tiene foto; no se cambió nada.')
        products[name] = main
    write_manifest(change)
    for _ in range(12):  # KV and the Worker keep their copy for up to a minute each.
        time.sleep(12)
        if site('product-images.json')['products'].get(name, {}).get('sha256') != main['sha256']:
            continue
        try:
            served = [hashlib.sha256(fetch(SITE + item['path'])[0]).hexdigest() for item, _, _ in files]
        except urllib.error.HTTPError as error:
            if error.code == 404:  # The list can arrive a moment before the picture itself.
                continue
            raise
        for (item, file, _), digest in zip(files, served):
            if digest != item['sha256']:
                raise SystemExit('La web no entrega bien ' + file + '. Usa undo para quitarla.')
        print('PUBLICADO y comprobado en lunivosv.com: ' + name)
        return
    raise SystemExit('Guardado, pero la web todavía no muestra ' + name + '. Vuelve a comprobar con status.')


def need(name, images, pending):
    if name in images:
        raise SystemExit(name + ' ya tiene foto; no se reemplaza.')
    if name.endswith('|' + UNKNOWN):
        raise SystemExit('El proveedor no confirma el color; no se publica una foto.')
    if name not in pending:
        raise SystemExit(name + ' no aparece entre los equipos visibles sin foto.')


def from_repo(name, entry):
    files, model, color = [], *name.split('|')
    for index, item in enumerate([entry, *entry.get('gallery', [])][:MAX_PHOTOS]):
        data = git(item['path'])
        if hashlib.sha256(data).hexdigest() != item['sha256']:
            raise ValueError('El archivo del repositorio no coincide con su registro: ' + item['path'])
        files.append(photo(data, model, color, index, **{k: v for k, v in item.items() if k not in ('model', 'color', 'gallery')}))
    return files


def main():
    parser = argparse.ArgumentParser(description='Fotos nuevas para lunivosv.com')
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('status')
    for command in ('ready', 'add', 'undo'):
        sub = commands.add_parser(command)
        sub.add_argument('--apply', action='store_true')
        if command != 'ready':
            sub.add_argument('--model', required=True)
            sub.add_argument('--color', required=True)
        if command == 'add':
            sub.add_argument('--official-color', required=True)
            sub.add_argument('--page', required=True)
            sub.add_argument('--image', action='append', required=True)
    args = parser.parse_args()

    if args.command == 'undo':
        name = args.model + '|' + args.color

        def change(products):
            if not products.get(name, {}).get('path', '').startswith('assets/products/auto-'):
                raise SystemExit(name + ' no fue publicada con esta herramienta; no se cambió nada.')
            del products[name]
        if args.apply:
            write_manifest(change)
            print('Retirada: ' + name + ' (puede tardar dos minutos en verse).')
        else:
            change(json.loads(kv('GET', 'img:manifest'))['products'])
            print('Simulación: se retiraría ' + name)
        return

    images, pending = web()
    repo = json.loads(git('product-images.json'))['products']
    ready = [name for name in repo if name not in images and not name.endswith('|' + UNKNOWN)]
    if args.command == 'status':
        print(json.dumps({'sinColorConfirmado': [n for n in pending if n.endswith('|' + UNKNOWN)], 'listasEnElRepositorio': ready,
                          'porBuscar': [n for n in pending if n not in ready and not n.endswith('|' + UNKNOWN)]}, ensure_ascii=False, indent=1))
    elif args.command == 'ready':
        for name in ready:
            publish(name, from_repo(name, repo[name]), args.apply)
        if not ready:
            print('No hay fotos del repositorio por publicar.')
    else:
        name = args.model + '|' + args.color
        need(name, images, pending)
        page = urllib.parse.urlsplit(args.page)
        if page.scheme != 'https' or not any(page.hostname == h or (page.hostname or '').endswith('.' + h) for h in PAGES):
            raise SystemExit('La página de origen debe ser de Apple o Samsung.')
        if len(set(args.image)) != len(args.image) or len(args.image) > MAX_PHOTOS:
            raise SystemExit('Usa hasta ocho fotos distintas.')
        files = []
        for index, url in enumerate(args.image):
            if not allowed(url, OFFICIAL):
                raise SystemExit('Solo se aceptan fotos de los sitios oficiales de Apple y Samsung: ' + url)
            data, final = fetch(url)
            if not allowed(final, OFFICIAL):
                raise SystemExit('La foto lleva a otro sitio: ' + final)
            extra = {'label': 'Vista %d' % (index + 1)} if index else {}
            files.append(photo(data, args.model, args.color, index, sourceImage=url, sourcePage=args.page,
                               credit=OFFICIAL[urllib.parse.urlsplit(url).hostname], officialColor=args.official_color, **extra))
        publish(name, files, args.apply)


if __name__ == '__main__':
    main()
