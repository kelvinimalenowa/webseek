(() => {
    const results = document.querySelector('.discover-results')
    if (!results) return
    const cards = [...results.querySelectorAll('.discover-business')]
    const controls = results.querySelector('[data-discover-hide-controls]')
    const summary = results.querySelector('[data-discover-hide-summary]')
    const restore = results.querySelector('[data-discover-show-hidden]')
    const empty = results.querySelector('[data-discover-all-hidden]')
    const grid = results.querySelector('.discover-businesses')
    const count = results.querySelector('[data-discover-count]')
    const tabCount = document.querySelector('[data-discover-tab-count]')
    if (!cards.length || !controls || !summary || !restore || !empty || !grid || !count) return

    function update(message = '') {
        const visible = cards.filter(card => !card.hidden).length
        const hidden = cards.length - visible
        count.textContent = `${visible} ${visible === 1 ? 'result' : 'results'}`
        if (tabCount) tabCount.textContent = String(visible)
        summary.textContent = `${message}${visible} of ${cards.length} results shown${hidden ? ` · ${hidden} hidden` : ''}.`
        restore.textContent = `Show hidden (${hidden})`
        restore.hidden = hidden === 0
        empty.hidden = visible !== 0
        grid.hidden = visible === 0
    }

    cards.forEach((card, index) => {
        const button = card.querySelector('[data-discover-hide]')
        if (!button) return
        button.hidden = false
        button.addEventListener('click', () => {
            card.hidden = true
            update('Result hidden. ')
            // Keep keyboard focus on a visible control after removing its card.
            const nextCard = cards.slice(index + 1).find(item => !item.hidden)
                || cards.slice(0, index).reverse().find(item => !item.hidden)
            const nextButton = nextCard?.querySelector('[data-discover-hide]')
            if (nextButton) nextButton.focus({ preventScroll: true })
            else restore.focus()
        })
    })

    restore.addEventListener('click', () => {
        cards.forEach(card => { card.hidden = false })
        update('Hidden results restored. ')
        cards[0].querySelector('[data-discover-hide]')?.focus({ preventScroll: true })
    })

    controls.hidden = false
    update()
})()
