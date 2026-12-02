// These links work through Express without JS; enhance them with local tabs.
(() => {
    const tabs = [...document.querySelectorAll('[data-dashboard-tab]')]
    const panels = [...document.querySelectorAll('[data-dashboard-panel]')]
    const sidebarLinks = [...document.querySelectorAll('[data-dashboard-link]')]
    const nav = document.querySelector('.dashboard-tabs')
    if (tabs.length !== 3 || panels.length !== 3 || !nav) return
    nav.setAttribute('role', 'tablist')
    tabs.forEach(tab => {
        tab.setAttribute('role', 'tab')
        tab.setAttribute('aria-controls', `dashboard-panel-${tab.dataset.dashboardTab}`)
        tab.removeAttribute('aria-current')
    })
    panels.forEach(panel => panel.setAttribute('role', 'tabpanel'))

    function select(view, focus = false, updateUrl = true) {
        const selected = tabs.find(tab => tab.dataset.dashboardTab === view)
        if (!selected) return
        tabs.forEach(tab => {
            const active = tab === selected
            tab.setAttribute('aria-selected', String(active))
            tab.tabIndex = active ? 0 : -1
        })
        panels.forEach(panel => { panel.hidden = panel.dataset.dashboardPanel !== view })
        sidebarLinks.forEach(link => {
            if (link.dataset.dashboardLink === view) link.setAttribute('aria-current', 'location')
            else link.removeAttribute('aria-current')
        })
        if (focus) selected.focus({ preventScroll: true })
        if (updateUrl) {
            try { window.history.replaceState(null, '', selected.href) } catch { }
        }
    }
    function plainClick(event) {
        return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
    }
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', event => {
            if (!plainClick(event)) return
            event.preventDefault()
            select(tab.dataset.dashboardTab, true)
        })
        tab.addEventListener('keydown', event => {
            let next
            if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length]
            if (event.key === 'ArrowLeft') next = tabs[(index + tabs.length - 1) % tabs.length]
            if (event.key === 'Home') next = tabs[0]
            if (event.key === 'End') next = tabs[tabs.length - 1]
            if (event.key === ' ') next = tab
            if (!next) return
            event.preventDefault()
            select(next.dataset.dashboardTab, true)
        })
    })
    sidebarLinks.forEach(link => link.addEventListener('click', event => {
        if (!plainClick(event)) return
        event.preventDefault()
        select(link.dataset.dashboardLink, true)
    }))
    const initial = panels.find(panel => !panel.hidden)
    select(initial?.dataset.dashboardPanel || 'pipeline', false, false)
})()
