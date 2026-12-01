// SPDX-License-Identifier: GPL-3.0-or-later
// Pure helpers for Browser Switcher (no Plasma/QML dependencies, unit-tested in tests/logic).
.pragma library

// Escape shell argument to prevent injection
function escapeShellArg(arg) {
    if (!arg) return "''"
    return "'" + String(arg).replace(/'/g, "'\\''") + "'"
}

// Strict allowlist for browser ids (desktop file names) before they reach a shell command.
// No leading dot, no slash, no whitespace, no shell metacharacters.
function isValidBrowserId(id) {
    return typeof id === "string" && id.length <= 255 && /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/.test(id)
}

// Detect browser type from path
function detectBrowserType(filePath) {
    if (filePath.includes("/flatpak/")) return "Flatpak"
    if (filePath.includes("/snapd/")) return "Snap"
    return ""
}

// Split an Exec value into arguments per the Desktop Entry spec: arguments are
// separated by unquoted spaces, double quotes group, backslash escapes ("`$\\)
// inside quotes. Field codes (%f %u ...) are removed; %% becomes %.
// shortcut: single-quote and tab handling are not in the spec; unterminated quotes keep the rest.
function tokenizeExec(exec) {
    var args = [], cur = '', has = false, inQuote = false
    for (var i = 0; i < exec.length; i++) {
        var c = exec[i]
        if (inQuote) {
            if (c === '\\' && i + 1 < exec.length && '"`$\\'.indexOf(exec[i + 1]) !== -1) {
                cur += exec[++i]
            } else if (c === '"') {
                inQuote = false
            } else {
                cur += c
            }
        } else if (c === '"') {
            inQuote = true; has = true
        } else if (c === ' ') {
            if (has || cur) args.push(cur)
            cur = ''; has = false
        } else {
            cur += c
        }
    }
    if (has || cur) args.push(cur)
    return args
        .map(a => a.replace(/%(.)/g, (m, k) => k === '%' ? '%' : ''))
        .filter(a => a !== '')
}

// Parse desktop file content; returns a browser object or null
function parseDesktopFile(content, fileName, browserType) {
    var lines = content.split('\n')
    var entry = {}
    var inDesktopEntry = false

    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim()

        if (line === '[Desktop Entry]') {
            inDesktopEntry = true
            continue
        }

        if (line.startsWith('[') && line !== '[Desktop Entry]') {
            inDesktopEntry = false
            continue
        }

        if (!inDesktopEntry) continue

        var eqIndex = line.indexOf('=')
        if (eqIndex === -1) continue

        var key = line.substring(0, eqIndex).trim()
        var value = line.substring(eqIndex + 1).trim()

        // Only get non-localized keys
        if (key.indexOf('[') === -1) {
            entry[key] = value
        }
    }

    // Check if this is a web browser (by Category OR MimeType)
    var hasWebBrowserCategory = entry.Categories && entry.Categories.indexOf('WebBrowser') !== -1
    var hasHttpHandler = entry.MimeType && entry.MimeType.indexOf('x-scheme-handler/http') !== -1
    if (!hasWebBrowserCategory && !hasHttpHandler) {
        return null
    }

    // Check if it's hidden or should not be displayed
    if (entry.NoDisplay === 'true' || entry.Hidden === 'true') {
        return null
    }

    return {
        id: fileName,
        name: entry.Name || fileName.replace('.desktop', ''),
        icon: entry.Icon || 'web-browser',
        exec: (tokenizeExec(entry.Exec || '')[0] || ''),
        type: browserType
    }
}

// Add browser to list unless its desktop file id or name was already seen
// (the id is what xdg-settings stores, so it is the real identity; exec is not unique, e.g. all Flatpaks).
// seen = { ids: {}, names: {} } is mutated. Returns true if added.
function addUniqueBrowser(list, seen, browser) {
    if (!browser || seen.ids[browser.id] || seen.names[browser.name]) return false
    list.push(browser)
    seen.ids[browser.id] = true
    seen.names[browser.name] = true
    return true
}

// Sort browsers alphabetically by name (in place)
function sortBrowsers(list) {
    list.sort((a, b) => a.name.localeCompare(b.name))
    return list
}

// Panel icon for the browser with the given id
function iconForBrowser(browsers, browserId) {
    if (!browserId) return "web-browser"
    var browser = browsers.find(b => b.id === browserId)
    return browser?.icon ?? "web-browser"
}
