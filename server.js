require('dotenv').config()

const express = require('express')
require('./config/database')

const app = express() //creating app
const session = require('express-session')
const { MongoStore } = require('connect-mongo')

const PORT = process.env.PORT || 3001
// Render sets RENDER=true. Live traffic is HTTPS, local development is plain http.
const isProduction = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true'

// Render's proxy handles HTTPS, so trust it to report the real protocol.
// Without this, Express thinks requests are http and won't send a secure cookie.
if (isProduction) {
    app.set('trust proxy', 1)
}

app.set('view engine', 'ejs') //rendering pages

app.use(express.static('public')) //pulls from public folder to make css & js accessible 
app.use(express.urlencoded({ extended: false }))

//middleware
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
        mongoUrl: process.env.MONGO_URI,
        collectionName: 'sessions'
    }),
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
        maxAge: 1000 * 60 * 60
    }
}))

require('./app/routes')(app) //loads the routes function and calls it with app

app.listen(PORT, () => {
    console.log(`WebSeek is running at http://localhost:${PORT}`)
})
