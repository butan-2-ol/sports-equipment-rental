const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');

const SALT_ROUNDS = 10;

function signToken(user) {
    return jwt.sign(
        { id: user.id, role: user.role, full_name: user.full_name },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );
}

/**
 * Public self-registration — always creates a 'renter'.
 * Staff/admin accounts are created separately by an admin (see createStaff).
 */
async function register(req, res, next) {
    const { full_name, email, password } = req.body;

    try {
        const [existing] = await pool.query(
            'SELECT id FROM users WHERE email = ? AND deleted_at IS NULL',
            [email]
        );
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: 'Email already registered' });
        }

        const password_hash = await bcrypt.hash(password, SALT_ROUNDS);

        const [result] = await pool.query(
            `INSERT INTO users (full_name, email, password_hash, role)
             VALUES (?, ?, ?, 'renter')`,
            [full_name, email, password_hash]
        );

        const user = { id: result.insertId, role: 'renter', full_name };
        const token = signToken(user);

        res.status(201).json({
            success: true,
            message: 'Registration successful',
            token,
            user: { id: user.id, full_name, email, role: 'renter' },
        });
    } catch (err) {
        next(err);
    }
}

/**
 * Admin-only: create a staff or admin account directly (no self-registration
 * for these roles). Mounted behind authGuard + requireRole('admin').
 */
async function createStaff(req, res, next) {
    const { full_name, email, password, role } = req.body;

    if (!['staff', 'admin'].includes(role)) {
        return res.status(400).json({ success: false, message: 'Role must be staff or admin' });
    }

    try {
        const [existing] = await pool.query(
            'SELECT id FROM users WHERE email = ? AND deleted_at IS NULL',
            [email]
        );
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: 'Email already registered' });
        }

        const password_hash = await bcrypt.hash(password, SALT_ROUNDS);

        const [result] = await pool.query(
            `INSERT INTO users (full_name, email, password_hash, role)
             VALUES (?, ?, ?, ?)`,
            [full_name, email, password_hash, role]
        );

        res.status(201).json({
            success: true,
            message: `${role} account created`,
            user: { id: result.insertId, full_name, email, role },
        });
    } catch (err) {
        next(err);
    }
}

async function login(req, res, next) {
    const { email, password } = req.body;

    try {
        const [rows] = await pool.query(
            `SELECT id, full_name, email, password_hash, role, is_active
             FROM users WHERE email = ? AND deleted_at IS NULL`,
            [email]
        );

        if (rows.length === 0) {
            return res.status(401).json({ success: false, message: 'Invalid email or password' });
        }

        const user = rows[0];

        if (!user.is_active) {
            return res.status(403).json({ success: false, message: 'Account is deactivated' });
        }

        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            return res.status(401).json({ success: false, message: 'Invalid email or password' });
        }

        const token = signToken(user);

        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: user.id,
                full_name: user.full_name,
                email: user.email,
                role: user.role,
            },
        });
    } catch (err) {
        next(err);
    }
}

/**
 * Returns the current authenticated user's profile.
 * Mounted behind authGuard.
 */
async function getProfile(req, res, next) {
    try {
        const [rows] = await pool.query(
            `SELECT id, full_name, email, role, created_at
             FROM users WHERE id = ? AND deleted_at IS NULL`,
            [req.user.id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        res.json({ success: true, user: rows[0] });
    } catch (err) {
        next(err);
    }
}

module.exports = { register, login, createStaff, getProfile };
