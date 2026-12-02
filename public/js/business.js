// Tabs enhance real GET links. Forms still use the existing server POST routes.
;(() => {
    const root = document.getElementById('app-content')
    if (!root?.dataset.businessView) return
    const views = ['overview', 'timeline', 'audit']
    const initialView = root.dataset.businessView
    const panels = [...root.querySelectorAll('[data-business-panel]')]
    const tabs = [...root.querySelectorAll('[data-business-tab]')]
    const activate = view => {
        if (!views.includes(view)) return
        root.dataset.businessView = view
        // Forms that return to the current tab follow client-side tab changes.
        for (const input of root.querySelectorAll('[data-current-view]')) input.value = view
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
    const viewFor = (url, target) => {
        const panel = target?.closest('[data-business-panel]')
        if (panel) return panel.dataset.businessPanel
        const view = url.searchParams.get('view')
        return view === 'crm' ? 'timeline' : views.includes(view) ? view : null
    }
    const applyLocation = () => {
        const url = new URL(window.location.href)
        const target = hashTarget(url)
        activate(viewFor(url, target) || initialView)
        if (target && root.contains(target)) reveal(target)
    }
    root.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        const link = event.target.closest?.('a[href]')
        if (!link || link.target || link.hasAttribute('download')) return
        const url = new URL(link.href, window.location.href)
        const current = new URL(window.location.href)
        if (url.origin !== current.origin || url.pathname !== current.pathname) return
        // These need fresh records from the server.
        for (const key of ['show', 'editActivity', 'editTask', 'draft']) {
            if (url.searchParams.get(key) !== current.searchParams.get(key)) return
        }
        const target = hashTarget(url)
        const view = viewFor(url, target)
        if (!view) return
        event.preventDefault()
        activate(view)
        url.searchParams.set('view', view)
        // Notices describe a finished POST, so don't keep them on refresh.
        for (const key of ['auditNotice', 'auditError', 'analysisError', 'notice']) url.searchParams.delete(key)
        if (url.href !== current.href) window.history.pushState(null, '', url.href)
        if (target) reveal(target)
        else root.scrollIntoView({ block: 'start' })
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

// Stage saves as soon as it changes. Without JS the Save button stays.
;(() => {
    const form = document.querySelector('[data-stage-form]')
    if (!form) return
    const select = form.querySelector('select')
    form.querySelector('[data-stage-save]').hidden = true
    select.addEventListener('change', () => form.requestSubmit ? form.requestSubmit() : form.submit())
})();

// Logging outreach on a New prospect suggests moving it to Contacted.
// The suggestion stops once the person picks a stage themselves.
;(() => {
    const form = document.querySelector('[data-composer]')
    if (!form) return
    const select = form.querySelector('[data-stage-select]')
    if (!select || form.dataset.currentStage !== 'new') return
    let touched = select.value !== ''
    select.addEventListener('change', () => { touched = true })
    const suggest = () => {
        if (touched) return
        const method = form.querySelector('input[name="method"]:checked')?.value
        select.value = method && method !== 'note' ? 'contacted' : ''
    }
    form.addEventListener('change', event => { if (event.target.name === 'method') suggest() })
    suggest()
})();

// Outreach draft: keep "Open in email app" in step with edits, and offer Copy.
;(() => {
    const form = document.querySelector('[data-draft]')
    if (!form) return
    const subject = form.querySelector('[name="subject"]')
    const body = form.querySelector('[name="body"]')
    const mailto = form.querySelector('[data-draft-mailto]')
    const copy = form.querySelector('[data-draft-copy]')
    const status = form.querySelector('[data-draft-status]')
    const to = encodeURIComponent(form.dataset.to || '').replace(/%40/g, '@')
    const update = () => {
        mailto.href = `mailto:${to}?subject=${encodeURIComponent(subject.value)}&body=${encodeURIComponent(body.value)}`
    }
    subject.addEventListener('input', update)
    body.addEventListener('input', update)
    if (navigator.clipboard?.writeText) {
        copy.hidden = false
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(`Subject: ${subject.value}\n\n${body.value}`)
                status.textContent = 'Copied.'
            } catch { status.textContent = 'Couldn\'t copy. Select the text instead.' }
            setTimeout(() => { status.textContent = '' }, 2500)
        })
    }
})();

// Native details menus work without JS; these enhancements close other menus,
// dismiss on outside click/focus, and return focus to the opener on Escape.
;(() => {
    const menus = [...document.querySelectorAll('[data-crm-menu]')]
    if (!menus.length) return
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

    if (!form || !button || !loading || !message || !elapsed || !reports) return

    let pending = false
    let timer = null
    let startedAt = 0
    const idleLabel = button.textContent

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
