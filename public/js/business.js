// Tabs enhance real GET links. Forms still use the existing server POST routes.
;(() => {
    const root = document.getElementById('app-content')
    if (!root?.dataset.businessView) return
    const views = ['overview', 'audit', 'crm']
    const initialView = root.dataset.businessView
    const panels = [...root.querySelectorAll('[data-business-panel]')]
    const tabs = [...root.querySelectorAll('[data-business-tab]')]
    const activate = view => {
        if (!views.includes(view)) return
        root.dataset.businessView = view
        for (const panel of panels) panel.hidden = panel.dataset.businessPanel !== view
        for (const tab of tabs) {
            const selected = tab.dataset.businessTab === view
            tab.setAttribute('aria-selected', String(selected))
            if (selected) tab.setAttribute('aria-current', 'page')
            else tab.removeAttribute('aria-current')
            tab.tabIndex = selected ? 0 : -1
        }
    }
    const hashTarget = url => {
        try { return url.hash ? document.getElementById(decodeURIComponent(url.hash.slice(1))) : null }
        catch { return null }
    }
    const reveal = (target, scroll = true) => {
        for (let ancestor = target; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
            if (ancestor.tagName === 'DETAILS') ancestor.open = true
        }
        if (scroll) {
            if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
            target.focus({ preventScroll: true })
            target.scrollIntoView({ block: 'start' })
        }
    }
    const applyLocation = () => {
        const url = new URL(window.location.href)
        const target = hashTarget(url)
        const targetPanel = target?.closest('[data-business-panel]')
        const view = targetPanel?.dataset.businessPanel || url.searchParams.get('view')
        activate(views.includes(view) ? view : initialView)
        if (targetPanel) reveal(target)
    }
    root.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        const link = event.target.closest?.('a[href]')
        if (!link || link.target || link.hasAttribute('download')) return
        const url = new URL(link.href, window.location.href)
        const current = new URL(window.location.href)
        if (url.origin !== current.origin || url.pathname !== current.pathname) return
        // Pagination must fetch the requested records from the server.
        if (url.searchParams.get('activityPage') !== current.searchParams.get('activityPage')) return
        // Opening/cancelling an editor needs a fresh, ownership-checked record.
        if (url.searchParams.get('editActivity') !== current.searchParams.get('editActivity')) return
        if (url.searchParams.get('editTask') !== current.searchParams.get('editTask')) return
        const target = hashTarget(url)
        const targetPanel = target?.closest('[data-business-panel]')
        const view = targetPanel?.dataset.businessPanel || url.searchParams.get('view')
        if (!views.includes(view)) return
        event.preventDefault()
        activate(view)
        url.searchParams.set('view', view)
        // Notices describe a completed POST; manual navigation clears them from
        // future refresh URLs, without modifying any saved data.
        for (const key of ['auditNotice','auditError','analysisError','notesSaved','contactSaved','activitySaved','activityUpdated','activityDeleted','taskSaved','taskUpdated','taskDeleted']) url.searchParams.delete(key)
        if (url.href !== current.href) window.history.pushState(null, '', url.href)
        if (targetPanel) reveal(target)
        else root.querySelector('.app-workspace-header').scrollIntoView({ block: 'start' })
    })
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('keydown', event => {
            const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
                : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
                    : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
            if (next < 0) return
            event.preventDefault()
            tabs[next].focus()
            tabs[next].click()
        })
    }
    window.addEventListener('popstate', applyLocation)
    window.addEventListener('hashchange', applyLocation)
    window.addEventListener('pageshow', applyLocation)
    applyLocation()
})();

// Native details menus work without JS; these enhancements close other menus,
// dismiss on outside click/focus, and return focus to the opener on Escape.
;(() => {
    const root = document.getElementById('crm-record-actions')
    if (!root) return
    const menus = [...root.querySelectorAll('[data-crm-menu]')]
    for (const menu of menus) {
        menu.addEventListener('toggle', () => {
            if (!menu.open) return
            for (const other of menus) if (other !== menu) other.open = false
        })
    }
    const dismissOutside = event => {
        for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false
    }
    document.addEventListener('click', dismissOutside)
    document.addEventListener('focusin', dismissOutside)
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return
        const menu = menus.find(item => item.open)
        if (!menu) return
        event.preventDefault()
        menu.open = false
        menu.querySelector('summary').focus()
    })
})();

// Enhance the normal POST form; the server still runs and saves the analysis.
(() => {
    // Evidence links reveal the saved facts; ordinary details controls still
    // work when JavaScript is disabled.
    document.addEventListener('click', event => {
        const link = event.target.closest?.('a[data-audit-evidence]')
        if (!link) return
        const fact = document.getElementById(link.hash.slice(1))
        if (!fact) return
        const details = fact.closest('details')
        if (details) details.open = true
        fact.focus({ preventScroll: true })
    })
    const form = document.getElementById('business-analysis-form')
    const button = document.getElementById('business-analysis-button')
    const loading = document.getElementById('business-analysis-loading')
    const message = document.getElementById('business-analysis-message')
    const elapsed = document.getElementById('business-analysis-elapsed')
    const reports = document.getElementById('business-analysis-reports')
    const mode = document.getElementById('audit-mode')
    const hint = document.getElementById('business-analysis-hint')

    if (!form || !button || !loading || !message || !elapsed || !reports) return

    let pending = false
    let timer = null
    let startedAt = 0
    const idleLabel = button.textContent
    const updateHint = () => {
        if (hint) hint.textContent = mode?.value === 'content'
            ? 'Generates a saved homepage content report without new PageSpeed measurements.'
            : 'Generates a saved website report with both device checks. This may take a few minutes.'
    }
    mode?.addEventListener('change', updateHint)

    function reset() {
        clearInterval(timer)
        timer = null
        pending = false
        button.disabled = false
        button.textContent = idleLabel
        button.removeAttribute('aria-busy')
        reports.removeAttribute('aria-busy')
        loading.hidden = true
        elapsed.textContent = '0:00'
        message.textContent = 'Preparing your website report…'
        updateHint()
    }

    form.addEventListener('submit', event => {
        if (pending) {
            event.preventDefault()
            return
        }

        pending = true
        startedAt = Date.now()
        button.disabled = true
        button.textContent = 'Analyzing…'
        button.setAttribute('aria-busy', 'true')
        reports.setAttribute('aria-busy', 'true')
        loading.hidden = false

        // Elapsed time is real; the API does not provide percentage progress.
        timer = setInterval(() => {
            const seconds = Math.floor((Date.now() - startedAt) / 1000)
            elapsed.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
            if (seconds >= 90 && message.textContent !== 'Taking longer than usual. Still waiting for the analysis response…') {
                message.textContent = 'Taking longer than usual. Still waiting for the analysis response…'
            }
        }, 1000)
    })

    // Restore the form when Back returns this page from the browser cache.
    window.addEventListener('pageshow', reset)
    window.addEventListener('pagehide', () => clearInterval(timer))
})()
