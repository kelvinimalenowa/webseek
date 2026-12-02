// Switch the two forms inside one card. Normal links still work without JS.
(() => {
    const account = document.getElementById('account')
    if (!account) return
    const tabs = [...account.querySelectorAll('[data-auth-tab]')]
    const panels = [...account.querySelectorAll('[data-auth-panel]')]
    const tabList = account.querySelector('.auth-tabs')
    if (tabs.length !== 2 || panels.length !== 2 || !tabList) return

    tabList.setAttribute('role', 'tablist')
    tabs.forEach(tab => {
        tab.setAttribute('role', 'tab')
        tab.setAttribute('aria-controls', `${tab.dataset.authTab}-panel`)
        tab.removeAttribute('aria-current')
    })
    panels.forEach(panel => {
        panel.setAttribute('role', 'tabpanel')
        panel.setAttribute('aria-labelledby', `${panel.dataset.authPanel}-tab`)
    })

    function select(mode, focusTab = false, updateUrl = true) {
        const selected = tabs.find(tab => tab.dataset.authTab === mode)
        if (!selected) return
        tabs.forEach(tab => {
            const active = tab === selected
            tab.setAttribute('aria-selected', String(active))
            tab.tabIndex = active ? 0 : -1
        })
        panels.forEach(panel => { panel.hidden = panel.dataset.authPanel !== mode })
        if (focusTab) selected.focus()
        if (updateUrl) {
            // Drop stale success/error query state while changing the active form.
            try { window.history.replaceState(null, '', selected.href) } catch { }
        }
    }

    function ordinaryClick(event) {
        return !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0
    }
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', event => {
            if (!ordinaryClick(event)) return
            event.preventDefault()
            select(tab.dataset.authTab, true)
        })
        tab.addEventListener('keydown', event => {
            let target
            if (event.key === ' ') target = tab
            if (event.key === 'ArrowRight') target = tabs[(index + 1) % tabs.length]
            if (event.key === 'ArrowLeft') target = tabs[(index + tabs.length - 1) % tabs.length]
            if (event.key === 'Home') target = tabs[0]
            if (event.key === 'End') target = tabs[tabs.length - 1]
            if (!target) return
            event.preventDefault()
            select(target.dataset.authTab, true)
        })
    })
    account.querySelectorAll('[data-auth-switch]').forEach(link => {
        link.addEventListener('click', event => {
            if (!ordinaryClick(event)) return
            event.preventDefault()
            select(link.dataset.authSwitch, true)
        })
    })

    // Respect the server-selected form after validation failures and redirects.
    const initial = panels.find(panel => !panel.hidden)
    select(initial?.dataset.authPanel || 'login', false, false)
})()
