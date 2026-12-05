const express = require('express');
const assetsController = require('../controllers/assets.controller');

const router = express.Router();

// Public on purpose: <img crossOrigin> / canvas image loads cannot send an
// Authorization header, and the endpoint only proxies public game icons from a
// fixed host with a strict path allow-list (see assets.controller.js).
router.get('/icon', assetsController.getIcon);

module.exports = router;
