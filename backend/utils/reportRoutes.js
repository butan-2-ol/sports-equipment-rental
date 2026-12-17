const express = require('express');
const router = express.Router();

const { getDashboardSummary } = require('../controllers/reportController');
const { authGuard, requireRole } = require('../middleware/auth');

router.get('/summary', authGuard, requireRole('admin', 'staff'), getDashboardSummary);

module.exports = router;
