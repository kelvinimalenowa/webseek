// Estimated project value: whole US dollars, 0 to 1,000,000.
const MAX_VALUE = 1000000

// Accepts "2500", "$2,500" or "2,500.00". Empty clears the value.
// Returns { value } (a number or null) or { error }.
function parseMoney(input) {
    if (input === undefined || input === null) return { value: null }
    if (typeof input !== 'string') return { error: 'Enter an amount in dollars.' }
    const clean = input.replace(/[\s$,]/g, '')
    if (!clean) return { value: null }
    if (!/^\d+(\.\d{1,2})?$/.test(clean)) return { error: 'Enter an amount in dollars, like 2,500.' }
    const value = Math.round(Number(clean))
    if (value > MAX_VALUE) return { error: 'Enter an amount up to $1,000,000.' }
    return { value }
}

const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
function formatMoney(value) {
    return typeof value === 'number' && Number.isFinite(value) ? formatter.format(value) : ''
}

module.exports = { parseMoney, formatMoney, MAX_VALUE }
