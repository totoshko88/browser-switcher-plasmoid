// SPDX-License-Identifier: GPL-3.0-or-later
// KDE Plasma Browser Switcher - Compact Representation (Panel Icon)

import QtQuick
import org.kde.kirigami as Kirigami

Kirigami.Icon {
    id: compactRoot

    property string currentIcon: "web-browser"

    signal activated()

    source: currentIcon
    active: compactMouse.containsMouse

    // Accessibility
    Accessible.role: Accessible.Button
    Accessible.name: i18n("Browser Switcher")
    Accessible.description: i18n("Click to switch default web browser")
    Accessible.onPressAction: compactRoot.activated()

    MouseArea {
        id: compactMouse
        anchors.fill: parent
        hoverEnabled: true
        acceptedButtons: Qt.LeftButton
        onClicked: compactRoot.activated()
    }

    // Track the pending icon during transition
    property string pendingSource: ""
    property bool isTransitioning: false

    // Smooth opacity behavior
    Behavior on opacity {
        NumberAnimation {
            duration: Kirigami.Units.shortDuration
            easing.type: Easing.InOutQuad
        }
    }

    // Handle icon changes with fade transition
    onCurrentIconChanged: {
        if (source === currentIcon) return

        if (!isTransitioning) {
            isTransitioning = true
            pendingSource = currentIcon
            opacity = 0.3
            iconTransitionTimer.start()
        } else {
            pendingSource = currentIcon
        }
    }

    Timer {
        id: iconTransitionTimer
        interval: Kirigami.Units.shortDuration
        onTriggered: {
            compactRoot.source = compactRoot.pendingSource
            compactRoot.opacity = 1.0
            compactRoot.isTransitioning = false

            if (compactRoot.pendingSource !== compactRoot.currentIcon) {
                compactRoot.currentIconChanged()
            }
        }
    }
}
