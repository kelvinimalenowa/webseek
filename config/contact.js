// Shared by the route and schema so saved contact details use the same limits.
const LIMITS = { name:120, role:120, email:254, phone:60 }
const singleLine = value => typeof value === 'string' && !/[\u0000-\u001f\u007f]/u.test(value)
const validEmail = value => value === '' || (singleLine(value) &&
    /^[^\s@<>(),;:"\\[\]]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value))
// Accept common local/international formatting and an optional extension.
// This is a format check; it does not verify that a number is reachable.
const validPhone = value => value === '' || (singleLine(value) &&
    /^\+?[\d ().-]+(?:\s*(?:ext\.?|x|#)\s*\d+)?$/i.test(value) && (value.match(/\d/g) || []).length >= 3)

function readContact(body) {
    const values = {}
    let error = ''
    for (const [field, label] of Object.entries({name:'Contact name',role:'Role',email:'Email',phone:'Phone'})) {
        const input = body?.[`contact${field.charAt(0).toUpperCase() + field.slice(1)}`]
        values[field] = typeof input === 'string' ? input.trim() : ''
        if (input !== undefined && typeof input !== 'string') error ||= `${label} must be text.`
        if (values[field].length > LIMITS[field]) error ||= `${label} must be ${LIMITS[field]} characters or fewer.`
        if (!singleLine(values[field])) error ||= `${label} must be on one line.`
    }
    if (!validEmail(values.email)) error ||= 'Enter a valid email address or leave it blank.'
    if (!validPhone(values.phone)) error ||= 'Enter a phone number with digits, common punctuation, and an optional extension, or leave it blank.'
    return { values, error }
}

module.exports = { LIMITS, singleLine, validEmail, validPhone, readContact }
