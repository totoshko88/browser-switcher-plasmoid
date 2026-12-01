// Plain-node tests for package/contents/ui/BrowserLogic.js (a QML `.pragma library`).
// The file is evaluated in a vm context so the QML-only `.pragma` line can be stripped.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..', '..')
const src = fs.readFileSync(path.join(root, 'package/contents/ui/BrowserLogic.js'), 'utf8')
assert.match(src, /^\.pragma library$/m, 'BrowserLogic.js must stay a .pragma library')
const L = vm.createContext({})
vm.runInContext(src.replace(/^\.pragma library$/m, ''), L)

const fixture = (n) => fs.readFileSync(path.join(root, 'tests/fixtures', n), 'utf8')
const parse = (n, type = '') => L.parseDesktopFile(fixture(n), n, type)

test('normal desktop file: non-localized Name, icon, exec first token, id', () => {
  assert.deepEqual({ ...parse('firefox.desktop', 'Snap') }, {
    id: 'firefox.desktop', name: 'Firefox Web Browser', icon: 'firefox',
    exec: '/usr/lib/firefox/firefox', type: 'Snap',
  })
})

test('localized Name[xx] keys are ignored; falls back to file name', () => {
  const b = parse('localized-only.desktop')
  assert.equal(b.name, 'localized-only')
  assert.equal(b.icon, 'foo')
})

test('missing Name/Icon/Exec get defaults', () => {
  const b = parse('no-exec-no-icon.desktop')
  assert.equal(b.name, 'no-exec-no-icon')
  assert.equal(b.icon, 'web-browser')
  assert.equal(b.exec, '')
})

test('NoDisplay=true and Hidden=true are rejected', () => {
  assert.equal(parse('nodisplay.desktop'), null)
  assert.equal(parse('hidden.desktop'), null)
})

test('browser detected by x-scheme-handler/http MimeType alone', () => {
  const b = parse('mime-only.desktop')
  assert.equal(b.name, 'Mime Browser')
  assert.equal(b.exec, 'mimebrowser')
})

test('non-browser entry is rejected', () => {
  assert.equal(parse('not-browser.desktop'), null)
})

test('Desktop Action sections do not leak into the entry', () => {
  assert.notEqual(parse('firefox.desktop'), null)
  const b = parse('after-actions.desktop')
  assert.equal(b.name, 'Entry After Action')
  assert.equal(b.exec, 'late')
})

test('whitespace around keys/values and CRLF line endings are tolerated', () => {
  const b = parse('crlf-spaces.desktop')
  assert.equal(b.name, 'Spaced Browser')
  assert.equal(b.exec, 'spaced')
})

test('empty and garbage input return null without throwing', () => {
  assert.equal(L.parseDesktopFile('', 'x.desktop', ''), null)
  assert.equal(parse('garbage.desktop'), null)
})

test('duplicate keys: last one wins', () => {
  assert.equal(parse('duplicate-keys.desktop').name, 'Second')
})

test('detectBrowserType recognises flatpak, snap and native paths', () => {
  assert.equal(L.detectBrowserType('/var/lib/flatpak/exports/share/applications/a.desktop'), 'Flatpak')
  assert.equal(L.detectBrowserType('/home/u/.local/share/flatpak/exports/share/applications/a.desktop'), 'Flatpak')
  assert.equal(L.detectBrowserType('/var/lib/snapd/desktop/applications/a.desktop'), 'Snap')
  assert.equal(L.detectBrowserType('/usr/share/applications/a.desktop'), '')
})

test('escapeShellArg quotes, escapes single quotes, handles empty', () => {
  assert.equal(L.escapeShellArg('a b.desktop'), "'a b.desktop'")
  assert.equal(L.escapeShellArg("it's"), "'it'\\''s'")
  assert.equal(L.escapeShellArg('$(id); `id`'), "'$(id); `id`'")
  assert.equal(L.escapeShellArg(''), "''")
  assert.equal(L.escapeShellArg(undefined), "''")
})

test('addUniqueBrowser drops duplicates by id and by name', () => {
  const list = [], seen = { ids: {}, names: {} }
  const mk = (id, name, exec) => ({ id, name, icon: 'i', exec, type: '' })
  assert.equal(L.addUniqueBrowser(list, seen, mk('a.desktop', 'A', 'a')), true)
  assert.equal(L.addUniqueBrowser(list, seen, mk('a.desktop', 'A2', 'a2')), false)
  assert.equal(L.addUniqueBrowser(list, seen, mk('b.desktop', 'A', 'b')), false)
  assert.equal(L.addUniqueBrowser(list, seen, null), false)
  assert.equal(L.addUniqueBrowser(list, seen, mk('c.desktop', 'C', 'c')), true)
  assert.deepEqual(list.map(b => b.id), ['a.desktop', 'c.desktop'])
})

test('sortBrowsers sorts alphabetically by name', () => {
  const l = L.sortBrowsers([{ name: 'Vivaldi' }, { name: 'brave' }, { name: 'Chromium' }])
  assert.deepEqual(l.map(b => b.name), ['brave', 'Chromium', 'Vivaldi'])
})

test('iconForBrowser: matches id, falls back for unknown/empty id', () => {
  const bs = [{ id: 'firefox.desktop', icon: 'firefox' }, { id: 'x.desktop' }]
  assert.equal(L.iconForBrowser(bs, 'firefox.desktop'), 'firefox')
  assert.equal(L.iconForBrowser(bs, 'nope.desktop'), 'web-browser')
  assert.equal(L.iconForBrowser(bs, ''), 'web-browser')
  assert.equal(L.iconForBrowser(bs, 'x.desktop'), 'web-browser')
})

test('addUniqueBrowser: Flatpak browsers sharing "flatpak run" exec all appear', () => {
  const list = [], seen = { ids: {}, names: {} }
  for (const f of ['org.mozilla.firefox.desktop', 'com.google.Chrome.desktop']) {
    L.addUniqueBrowser(list, seen, parse(f, 'Flatpak'))
  }
  assert.deepEqual(list.map(b => b.id), ['org.mozilla.firefox.desktop', 'com.google.Chrome.desktop'])
  assert.deepEqual(list.map(b => b.exec), ['flatpak', 'flatpak'])
})

test('addUniqueBrowser: same desktop file id from two directories appears once', () => {
  const list = [], seen = { ids: {}, names: {} }
  assert.equal(L.addUniqueBrowser(list, seen, parse('org.mozilla.firefox.desktop', 'Flatpak')), true)
  assert.equal(L.addUniqueBrowser(list, seen, parse('org.mozilla.firefox.desktop', '')), false)
  assert.equal(list.length, 1)
})

test('flatpak id stays the full desktop file id so default marker matches xdg-settings', () => {
  const b = parse('org.mozilla.firefox.desktop', 'Flatpak')
  assert.equal(L.iconForBrowser([b], 'org.mozilla.firefox.desktop'), 'org.mozilla.firefox')
})

const tok = (e) => [...L.tokenizeExec(e)] // copy: arrays from the vm realm differ in prototype

test('tokenizeExec: plain, quoted paths with spaces, escapes, field codes', () => {
  assert.deepEqual(tok('foo --bar %U'), ['foo', '--bar'])
  assert.deepEqual(tok('"/opt/My Browser/bin/mb" --new-window %u'), ['/opt/My Browser/bin/mb', '--new-window'])
  assert.deepEqual(tok('"/opt/a \\"b\\"/run" x'), ['/opt/a "b"/run', 'x'])
  assert.deepEqual(tok('"a\\\\b" "c\\$d"'), ['a\\b', 'c$d'])
  assert.deepEqual(tok('x 100%% %f %F'), ['x', '100%'])
  assert.deepEqual(tok('  a   b  '), ['a', 'b'])
  assert.deepEqual(tok(''), [])
})

test('parseDesktopFile: exec is the unquoted program path', () => {
  assert.equal(parse('quoted-exec.desktop').exec, '/opt/My Browser/bin/mb')
  assert.equal(parse('escaped-quote-exec.desktop').exec, '/opt/a "b"/run')
  assert.equal(parse('fieldcode-exec.desktop').exec, 'fieldbrowser')
})

test('isValidBrowserId accepts real desktop file names', () => {
  for (const id of ['firefox.desktop', 'org.mozilla.firefox.desktop', 'google-chrome.desktop', 'brave-browser', 'a+b_c-1.desktop']) {
    assert.equal(L.isValidBrowserId(id), true, id)
  }
})

test('isValidBrowserId rejects hostile or malformed ids', () => {
  const hostile = ['$(id).desktop', '`id`.desktop', 'a;b.desktop', "a'b.desktop", 'a"b.desktop', 'a b.desktop',
    'a|b', 'a&b', 'a>b', 'a\nb.desktop', 'a\n', '', '.hidden.desktop', '../x.desktop', 'a/b.desktop',
    '${HOME}', 'a'.repeat(300) + '.desktop', undefined, null, 42, {}]
  for (const id of hostile) assert.equal(L.isValidBrowserId(id), false, JSON.stringify(id))
})

test('escapeShellArg neutralises newlines and keeps quotes balanced', () => {
  assert.equal(L.escapeShellArg('a\nb'), "'a\nb'")
  assert.equal(L.escapeShellArg("'"), "''\\'''")
  assert.equal(L.escapeShellArg("a'b"), "'a'\\''b'")
})
