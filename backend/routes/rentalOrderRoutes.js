const express = require('express');
const router = express.Router();

const {
    createOrder, getAllOrders, approveOrder, rejectOrder, cancelOrder, returnOrder
} = require('../controllers/rentalOrdersController');
const { authGuard, requireRole } = require('../middleware/auth');

router.post('/', authGuard, createOrder);
router.get('/', authGuard, getAllOrders);
router.put('/:id/approve', authGuard, requireRole('admin', 'staff'), approveOrder);
router.put('/:id/reject', authGuard, requireRole('admin', 'staff'), rejectOrder);
router.put('/:id/return', authGuard, requireRole('admin', 'staff'), returnOrder);
router.put('/:id/cancel', authGuard, cancelOrder);

module.exports = router;
