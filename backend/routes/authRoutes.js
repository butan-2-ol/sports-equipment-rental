const express = require('express');
const router = express.Router();

const { register, login, createStaff, getProfile } = require('../controllers/authController');
const { registerRules, loginRules, createStaffRules } = require('../middleware/authValidators');
const { authGuard, requireRole } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/rateLimiters');

// Public
router.post('/register', registerRules, register);
router.post('/login', loginLimiter, loginRules, login);

// Authenticated
router.get('/me', authGuard, getProfile);

// Admin-only: create staff/admin accounts
router.post('/staff', authGuard, requireRole('admin'), createStaffRules, createStaff);

module.exports = router;
