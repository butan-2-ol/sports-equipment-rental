const express = require('express');
const router = express.Router();

const {
    newRental, getAllRentals, approveRental, rejectRental, cancelRental, returnRental
} = require('../controllers/rentalsController');
const { authGuard, requireRole } = require('../middleware/auth');

router.post('/', authGuard, newRental);
router.get('/', authGuard, getAllRentals);
router.put('/:id/approve', authGuard, requireRole('admin', 'staff'), approveRental);
router.put('/:id/reject', authGuard, requireRole('admin', 'staff'), rejectRental);
router.put('/:id/return', authGuard, requireRole('admin', 'staff'), returnRental);
router.put('/:id/cancel', authGuard, cancelRental);

module.exports = router;
