const express = require('express');
const profileController = require('../controllers/profile.controller');
const authMiddleware = require('../middleware/auth.middleware');

const router = express.Router();

router.get('/', authMiddleware, profileController.getProfile);
router.get('/history', authMiddleware, profileController.getHistory);
router.get('/diff', authMiddleware, profileController.getDiff);
router.post('/refresh', authMiddleware, profileController.refreshProfile);

module.exports = router;
