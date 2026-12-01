#!/usr/bin/env python3
"""Bundle the app into one self-contained HTML file.

Everything — styles, scripts, all 45 logos — is inlined, and the build is
pinned to the local sandbox: no Firebase, no sign-in, no access to the
family's real data. Handy for showing someone the app over a link, or for
opening it straight off a phone with no server.

    python3 tools/build-standalone.py [out.html]
"""
import base64, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
OUT = sys.argv[1] if len(sys.argv) > 1 else 'layher-streaming-standalone.html'
MIME = {'.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg'}

read = lambda name: open(os.path.join(ROOT, name), encoding='utf-8').read()

# Logos become data URIs, so the page needs nothing from the network.
logos = {}
for f in sorted(os.listdir(os.path.join(ROOT, 'logos'))):
    ext = os.path.splitext(f)[1].lower()
    if ext not in MIME:
        continue
    blob = open(os.path.join(ROOT, 'logos', f), 'rb').read()
    logos['logos/' + f] = f"data:{MIME[ext]};base64,{base64.b64encode(blob).decode()}"

data = read('data.js')
for path, uri in logos.items():
    data = data.replace(f"'{path}'", f"'{uri}'")
data = re.sub(r'^export const', 'const', data, flags=re.M)
leftover = re.findall(r'logos/[a-z0-9.-]+', data)
assert not leftover, f'logo path with no file: {leftover[:3]}'

lib = re.sub(r'^export (const|function)', r'\1', read('lib.js'), flags=re.M)

# Keep only the localStorage backend from store.js, verbatim.
store_src = read('store.js')
store = store_src[store_src.index('function createLocalStore'):
                  store_src.index("// Turn Firebase's error codes")].rstrip()
store += ('\n\n// This build is the local sandbox only: no Firebase, no family data.\n'
          'async function createStore(handlers) {\n  return createLocalStore(handlers, null);\n}\n')

app = read('app.js')
app = re.sub(r"^import \{[\s\S]*?\} from '\./(data|store|lib)\.js';\n", '', app, flags=re.M)
app = app.replace("import { applyImports } from './imports.js';\n",
                  "const applyImports = async () => [];   // sandbox: never writes family data\n")
assert 'import ' not in app, 'an import survived the strip'
app = app[:app.index('// Offline shell + add-to-home-screen support')].rstrip() + '\n'
app = app.replace("state.demo = params.get('demo') === '1';",
                  "state.demo = params.get('demo') !== '0';   // sample data on by default here")
app = app.replace("const preview = state.demo || params.get('preview') === '1';",
                  "const preview = true;")
# Inline event handlers trip strict content-security policies; delegate instead.
app = app.replace('\n        onerror="window.__logoFail(this)">', '>')
app = app.replace("window.__logoFail = (img) => {",
                  "document.addEventListener('error', (e) => {\n"
                  "  if (e.target && e.target.tagName === 'IMG') window.__logoFail(e.target);\n"
                  "}, true);\n\nwindow.__logoFail = (img) => {")
assert 'onerror=' not in app

open(OUT, 'w', encoding='utf-8').write(f"""<title>Layher Streaming</title>
<style>
{read('styles.css')}
/* This build runs inside a hosted page rather than a standalone app shell. */
html, body {{ min-height: 100%; }}
</style>

<div id="app">
  <div id="screen-root" aria-live="polite"></div>
  <div id="sheet-root"></div>
  <div id="toast-root"></div>
</div>

<script type="module">
{lib}
{data}
{store}
{app}
</script>
""")
print(f'{OUT}  ({os.path.getsize(OUT) / 1024 / 1024:.2f} MB, {len(logos)} logos inlined)')
