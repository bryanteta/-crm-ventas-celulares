#!/usr/bin/env python3
"""Prepares a change of lunivosv.com asked from the Telegram bot. It never publishes.

  start ID DIR      shows the request and copies the current site files to DIR
  check DIR         compares DIR with the start and applies the safety rules
  preview ID DIR    saves the version and prints its private address
  send ID DIR --summary TEXT --photos A.jpg [B.jpg …]
                    sends the preview to the person in Telegram, with one to four pictures
  done ID --summary TEXT        tells the person the result of a request for device photos
  fail ID --summary TEXT        tells the person why the change was not prepared

Editable files: index.html, styles.css, hero.css, theme.css, new-year.css, seo.css,
catalog.js, gallery.js and theme.js. New files go in DIR/web/ (css, js, webp, png, jpg,
svg, woff2) and are used from the page as "web/name.ext". When a css or js file changes,
its "?v=" in index.html must change too, or phones keep showing the old one.
"""
import argparse, hashlib, json, os, re, sys, urllib.error, urllib.request

ACCOUNT = '6fce55b9aa09296387398060737c9892'
KV = f'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/storage/kv/namespaces/dec5b6ecdfda43bea9741acc1a139b64/values/'
PREVIEW = 'https://lunivo-vista-previa.bra0307h.workers.dev'
BOT = 'https://lunivosv.com/telegram/cambio'
SITE_FILES = ['index.html', 'styles.css', 'hero.css', 'theme.css', 'new-year.css', 'seo.css', 'catalog.js', 'gallery.js', 'theme.js']
EXTRA = re.compile(r'web/[a-z0-9][a-z0-9-]{0,80}\.(css|js|webp|png|jpg|svg|woff2)')
RELEASE = re.compile(r'[a-f0-9]{32}')
# Parts of the page that catalog.js needs; without them the catalog does not load.
NEEDED_IDS = ['products', 'count', 'theme-toggle', 'consult']


def request(url, method='GET', data=None, headers=None):
    call = urllib.request.Request(url, data, {'User-Agent': 'lunivo-web-change', **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(call, timeout=60) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def kv_get(key):
    status, body = request(KV + key.replace(':', '%3A'), headers={'Authorization': 'Bearer x'})
    if status == 404:
        return None
    if status != 200:
        sys.exit(f'No se pudo leer {key.split(":")[0]} en Cloudflare ({status}).')
    return body


def kv_put(key, data):
    status, _ = request(KV + key.replace(':', '%3A'), 'PUT', data, {'Authorization': 'Bearer x', 'Content-Type': 'application/octet-stream'})
    if status != 200:
        sys.exit(f'No se pudo guardar {key.split(":")[0]} en Cloudflare ({status}).')


def digest(data):
    return hashlib.sha256(data).hexdigest()[:32]


def load_change(change_id):
    if not RELEASE.fullmatch(change_id):
        sys.exit('El número de solicitud no es válido.')
    body = kv_get('change:' + change_id)
    if not body:
        sys.exit('Esa solicitud no existe. No hagas ningún cambio.')
    change = json.loads(body)
    if change['status'] != 'working':
        sys.exit(f'Esa solicitud ya no está en proceso ({change["status"]}). No hagas ningún cambio.')
    return change


def read_dir(folder):
    found = {}
    for base, _, names in os.walk(folder):
        for name in names:
            full = os.path.join(base, name)
            relative = os.path.relpath(full, folder).replace(os.sep, '/')
            if relative == '.start.json' or relative.startswith('.input'):
                continue
            if os.path.islink(full):
                sys.exit(f'{relative} es un enlace; usa archivos normales.')
            with open(full, 'rb') as file:
                found[relative] = file.read()
    return found


def start(args):
    change = load_change(args.id)
    if os.path.isdir(args.dir) and os.listdir(args.dir):
        sys.exit('La carpeta debe estar vacía.')
    version = change.get('from') or change['base']
    release = {}
    if version != 'none':
        saved = kv_get('release:' + version)
        if not saved:
            sys.exit('No se encontró la versión de partida.')
        release = json.loads(saved)['files']
    os.makedirs(os.path.join(args.dir, 'web'), exist_ok=True)
    hashes = {}
    for name in SITE_FILES + [n for n in release if n not in SITE_FILES]:
        if name in release:
            data = kv_get('file:' + release[name]['hash'])
            if data is None or digest(data) != release[name]['hash']:
                sys.exit(f'No se pudo leer {name} de la versión de partida.')
        else:
            status, data = request(f'{PREVIEW}/__base/none/{name}')
            if status != 200 or len(data) < 100:
                sys.exit(f'No se pudo leer {name} de la web ({status}).')
        with open(os.path.join(args.dir, name), 'wb') as file:
            file.write(data)
        hashes[name] = digest(data)
    with open(os.path.join(args.dir, '.start.json'), 'w') as file:
        json.dump({'version': version, 'release': release, 'hashes': hashes}, file)
    if change.get('photo'):
        photo = kv_get('input:' + change['id'])
        if photo:
            with open(os.path.join(args.dir, '.input.jpg'), 'wb') as file:
                file.write(photo)
            print('Foto de referencia:', os.path.join(args.dir, '.input.jpg'))
    for text in change.get('earlier', []):
        print('Pedido anterior (ya incluido en estos archivos):', text)
    print('PEDIDO:', change['text'])


def references(html):
    return dict(re.findall(r'(?:src|href)="((?:web/)?[a-z0-9-]+\.(?:css|js))(\?v=[^"]*)?"', html))


def compare(folder):
    with open(os.path.join(folder, '.start.json')) as file:
        begin = json.load(file)
    now, errors = read_dir(folder), []
    for name in SITE_FILES:
        if name not in now:
            errors.append(f'Falta {name}.')
    for name, data in now.items():
        if name not in SITE_FILES and not EXTRA.fullmatch(name):
            errors.append(f'{name}: no se puede publicar ese archivo.')
        if len(data) > (1_000_000 if name.endswith(('.html', '.css', '.js', '.svg')) else 1_500_000):
            errors.append(f'{name}: pesa demasiado para un celular.')
        if name.endswith(('.html', '.css', '.js', '.svg')):
            try:
                data.decode('utf-8')
            except UnicodeDecodeError:
                errors.append(f'{name}: no es texto UTF-8.')
    if errors:
        return {}, {}, errors
    changed = {n: d for n, d in now.items() if begin['hashes'].get(n) != digest(d)}
    html = now['index.html'].decode()
    for key in NEEDED_IDS:
        if f'id="{key}"' not in html:
            errors.append(f'index.html: falta el elemento «{key}», que el catálogo necesita.')
    for name in ('customization-core.js', 'gallery.js', 'catalog.js', 'theme.js', 'styles.css'):
        if name not in references(html):
            errors.append(f'index.html: ya no carga {name}.')
    if re.search(r'<script[^>]+src="(?:https?:)?//', html):
        errors.append('index.html: no se permiten programas de otros sitios.')
    if re.search(r'<(?:iframe|object|embed|base)\b', html):
        errors.append('index.html: no se permiten iframe, object, embed ni base.')
    status, original = request(f'{PREVIEW}/__base/{begin["version"]}/index.html')
    if status != 200:
        errors.append(f'No se pudo comparar con la página de partida ({status}).')
    before = references(original.decode('utf-8', 'replace')) if status == 200 else {}
    for name in changed:
        if name.endswith(('.css', '.js')) and name in before and references(html).get(name) == before[name]:
            errors.append(f'index.html: cambia el "?v=" de {name}; si no, los celulares verán el archivo viejo.')
        if name.startswith('web/') and not any(name.encode() in d or name[4:].encode() in d for n, d in now.items() if n != name):
            errors.append(f'{name}: ningún archivo lo usa.')
    files = {n: v for n, v in begin['release'].items() if n in now}
    files.update({n: {'hash': digest(d), 'size': len(d)} for n, d in changed.items()})
    return changed, files, errors


def checked(folder):
    changed, files, errors = compare(folder)
    for error in errors:
        print('✗', error)
    if errors:
        sys.exit(1)
    if not changed:
        sys.exit('No hay cambios.')
    print('Cambian:', ', '.join(sorted(changed)))
    text = json.dumps({'files': dict(sorted(files.items()))}, separators=(',', ':'), sort_keys=True).encode()
    return changed, text


def check(args):
    checked(args.dir)
    print('✓ Reglas cumplidas')


def preview(args):
    load_change(args.id)
    changed, text = checked(args.dir)
    for data in changed.values():
        kv_put('file:' + digest(data), data)
    kv_put('release:' + digest(text), text)
    print('Vista previa:', f'{PREVIEW}/__ver/{digest(text)}')


def save_photos(release, paths):
    if not 1 <= len(paths) <= 4:
        sys.exit('Envía de una a cuatro imágenes.')
    names = []
    for path in paths:
        with open(path, 'rb') as file:
            data = file.read()
        if not data.startswith((b'\xff\xd8\xff', b'\x89PNG')) or len(data) > 5_000_000:
            sys.exit(f'{path}: debe ser JPG o PNG de menos de 5 MB.')
        kv_put('shot:' + digest(data), data)
        names.append(digest(data))
    kv_put('shots:' + release, json.dumps(names).encode())


def tell(change, **fields):
    body = json.dumps({'id': change['id'], 'key': change['key'], **fields}).encode()
    status, answer = request(BOT, 'POST', body, {'Content-Type': 'application/json'})
    print(answer.decode('utf-8', 'replace').strip())
    if status != 200:
        sys.exit(1)


def send(args):
    change = load_change(args.id)
    _, text = checked(args.dir)
    if kv_get('release:' + digest(text)) != text:
        sys.exit('Los archivos cambiaron después de la vista previa. Ejecuta preview y revísala otra vez.')
    save_photos(digest(text), args.photos)
    tell(change, status='ready', release=digest(text), summary=args.summary)


def fail(args):
    tell(load_change(args.id), status='failed', summary=args.summary)


def done(args):
    tell(load_change(args.id), status='done', summary=args.summary)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    for name, action, fields in (('start', start, ['id', 'dir']), ('check', check, ['dir']), ('preview', preview, ['id', 'dir']), ('send', send, ['id', 'dir', '--summary', '--photos']), ('done', done, ['id', '--summary']), ('fail', fail, ['id', '--summary'])):
        command = commands.add_parser(name)
        command.set_defaults(action=action)
        for field in fields:
            command.add_argument(field, **({'required': True} if field.startswith('--') else {}), **({'nargs': '+'} if field == '--photos' else {}))
    args = parser.parse_args()
    args.action(args)


if __name__ == '__main__':
    main()
