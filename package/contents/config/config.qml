// SPDX-License-Identifier: GPL-3.0-or-later
// KDE Plasma Browser Switcher - Configuration Model

import QtQuick
import org.kde.plasma.configuration

ConfigModel {
    ConfigCategory {
        name: i18n("General")
        icon: "configure"
        source: "ConfigGeneral.qml"
    }
}
