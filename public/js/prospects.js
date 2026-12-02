// Clicking anywhere on a row opens that prospect. Links inside the row, text
// selection and modified clicks (new tab) keep their normal behavior.
document.addEventListener('click', event => {
    const row = event.target.closest?.('tr[data-href]')
    if (!row || event.target.closest('a, button, input, select, textarea')) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (String(window.getSelection?.() || '').trim()) return
    window.location.href = row.dataset.href
})
