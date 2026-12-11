const { pool } = require('../config/db');
const { sendMail } = require('../config/mailer');

const DUE_DAYS = 7; // how many days after approval an order is due back

/**
 * Flips any 'approved' order whose due_date has passed into 'overdue'.
 * Called at the start of any read that lists orders, so the status is
 * always accurate at the moment someone actually looks — no separate
 * scheduled job needed for a project at this scale.
 */
async function markOverdueOrders() {
    await pool.query(
        `UPDATE rental_orders 
         SET status = 'overdue' 
         WHERE status = 'approved' AND due_date IS NOT NULL AND due_date < CURDATE()`
    );
}

/**
 * Creates a new rental order with multiple line items in one checkout —
 * the "cart" submission. Body shape:
 * { items: [{ equipment_id, quantity }, ...], notes }
 *
 * Runs as a transaction because it's genuinely all-or-nothing: if item 2
 * of 3 fails a stock check, we don't want item 1 already inserted.
 */
const createOrder = async (req, res) => {
    const { items, notes } = req.body;
    const connection = await pool.getConnection();

    try {
        if (!Array.isArray(items) || items.length === 0)
            return res.status(400).json({ message: 'At least one item is required to place an order' });

        for (const item of items) {
            if (!item.equipment_id || !item.quantity || item.quantity <= 0)
                return res.status(400).json({ message: 'Each item needs a valid equipment_id and quantity' });
        }

        await connection.beginTransaction();

        // Validate stock for every item BEFORE inserting anything
        for (const item of items) {
            const [equipmentRows] = await connection.query(
                `SELECT name, quantity_available FROM equipment WHERE id = ? AND is_active = TRUE`,
                [item.equipment_id]
            );

            if (equipmentRows.length === 0) {
                await connection.rollback();
                return res.status(404).json({ message: `Equipment ${item.equipment_id} not found` });
            }

            if (equipmentRows[0].quantity_available < item.quantity) {
                await connection.rollback();
                return res.status(400).json({
                    message: `Insufficient stock for "${equipmentRows[0].name}" — requested ${item.quantity}, only ${equipmentRows[0].quantity_available} available`
                });
            }
        }

        // All items validated — now create the order and its line items
        const [orderResult] = await connection.query(
            `INSERT INTO rental_orders (user_id, notes) VALUES (?, ?)`,
            [req.user.id, notes || null]
        );
        const orderId = orderResult.insertId;

        for (const item of items) {
            await connection.query(
                `INSERT INTO rental_items (order_id, equipment_id, quantity) VALUES (?, ?, ?)`,
                [orderId, item.equipment_id, item.quantity]
            );
        }

        await connection.commit();

        // Email confirmation — outside the transaction, since a failed email
        // should never roll back an already-committed order
        const emailResult = await sendMail({
            to: req.user.email,
            subject: 'Rental Order Received',
            html: `<p>Hi ${req.user.full_name},</p>
                   <p>We've received your rental order (#${orderId}) with ${items.length} item(s). An admin will review it shortly.</p>`
        });

        await pool.query(
            `INSERT INTO notifications_log (user_id, order_id, type, channel, status)
             VALUES (?, ?, 'request_confirmation', 'email', ?)`,
            [req.user.id, orderId, emailResult.success ? 'sent' : 'failed']
        );

        res.status(201).json({ message: 'Order created successfully', orderId });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({ message: 'Server error', error: err.message });
    } finally {
        connection.release();
    }
};

/**
 * Lists orders, each with its line items attached (equipment name + quantity
 * per item), plus the renter's name and the order's own timestamps.
 * Renters see only their own; admin/staff see everyone's.
 */
const getAllOrders = async (req, res) => {
    try {
        await markOverdueOrders();

        let query = `
            SELECT o.*, u.full_name AS renter_name, u.email AS renter_email
            FROM rental_orders o
            JOIN users u ON u.id = o.user_id
        `;
        const params = [];

        if (req.user.role === 'renter') {
            query += ` WHERE o.user_id = ?`;
            params.push(req.user.id);
        }

        query += ` ORDER BY o.requested_at DESC`;

        const [orders] = await pool.query(query, params);

        if (orders.length === 0) return res.status(200).json({ message: 'No orders found', orders: [] });

        // Attach line items (with equipment names) to each order
        const orderIds = orders.map(o => o.id);
        const [items] = await pool.query(
            `SELECT ri.*, e.name AS equipment_name
             FROM rental_items ri
             JOIN equipment e ON e.id = ri.equipment_id
             WHERE ri.order_id IN (?)`,
            [orderIds]
        );

        const ordersWithItems = orders.map(order => ({
            ...order,
            items: items.filter(i => i.order_id === order.id)
        }));

        res.status(200).json({ message: 'Orders retrieved successfully', orders: ordersWithItems });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

/**
 * Approves a whole order — decrements stock for EVERY line item,
 * sets a due_date DUE_DAYS from now, all in one transaction.
 */
const approveOrder = async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [orderRows] = await connection.query(
            `SELECT * FROM rental_orders WHERE id = ? AND status = 'pending'`,
            [id]
        );
        if (orderRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ message: 'Pending order not found' });
        }
        const order = orderRows[0];

        const [items] = await connection.query(
            `SELECT * FROM rental_items WHERE order_id = ?`,
            [id]
        );

        // Re-check stock for every item (stock could've changed since the order was placed)
        for (const item of items) {
            const [equipRows] = await connection.query(
                `SELECT quantity_available, name FROM equipment WHERE id = ?`,
                [item.equipment_id]
            );
            if (equipRows[0].quantity_available < item.quantity) {
                await connection.rollback();
                return res.status(400).json({
                    message: `Insufficient stock for "${equipRows[0].name}" to approve this order`
                });
            }
        }

        // Decrement stock for every item
        for (const item of items) {
            await connection.query(
                `UPDATE equipment SET quantity_available = quantity_available - ? WHERE id = ?`,
                [item.quantity, item.equipment_id]
            );
        }

        await connection.query(
            `UPDATE rental_orders 
             SET status = 'approved', approved_by = ?, approved_at = NOW(), due_date = DATE_ADD(NOW(), INTERVAL ? DAY)
             WHERE id = ?`,
            [req.user.id, DUE_DAYS, id]
        );

        const [userRows] = await connection.query(`SELECT email, full_name FROM users WHERE id = ?`, [order.user_id]);
        const renter = userRows[0];

        const emailResult = await sendMail({
            to: renter.email,
            subject: 'Your Rental Order Has Been Approved',
            html: `<p>Hi ${renter.full_name},</p>
                   <p>Your order #${order.id} (${items.length} item(s)) has been approved. Please return everything within ${DUE_DAYS} days.</p>`
        });

        await connection.query(
            `INSERT INTO notifications_log (user_id, order_id, type, channel, status)
             VALUES (?, ?, 'approval', 'email', ?)`,
            [order.user_id, order.id, emailResult.success ? 'sent' : 'failed']
        );

        await connection.commit();
        res.status(200).json({ message: 'Order approved successfully' });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({ message: 'Server error', error: err.message });
    } finally {
        connection.release();
    }
};

const rejectOrder = async (req, res) => {
    const { id } = req.params;

    try {
        const [orderRows] = await pool.query(
            `SELECT * FROM rental_orders WHERE id = ? AND status = 'pending'`,
            [id]
        );
        if (orderRows.length === 0) return res.status(404).json({ message: 'Pending order not found' });
        const order = orderRows[0];

        await pool.query(`UPDATE rental_orders SET status = 'rejected' WHERE id = ?`, [id]);

        const [userRows] = await pool.query(`SELECT email, full_name FROM users WHERE id = ?`, [order.user_id]);
        const renter = userRows[0];

        const emailResult = await sendMail({
            to: renter.email,
            subject: 'Your Rental Order Was Declined',
            html: `<p>Hi ${renter.full_name},</p><p>Unfortunately, your order #${order.id} was declined.</p>`
        });

        await pool.query(
            `INSERT INTO notifications_log (user_id, order_id, type, channel, status)
             VALUES (?, ?, 'rejection', 'email', ?)`,
            [order.user_id, order.id, emailResult.success ? 'sent' : 'failed']
        );

        res.status(200).json({ message: 'Order rejected successfully' });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

const cancelOrder = async (req, res) => {
    const { id } = req.params;

    try {
        const [orderRows] = await pool.query(
            `SELECT * FROM rental_orders WHERE id = ? AND status = 'pending'`,
            [id]
        );
        if (orderRows.length === 0) return res.status(404).json({ message: 'Pending order not found' });
        const order = orderRows[0];

        if (req.user.id !== order.user_id)
            return res.status(403).json({ message: 'Insufficient permissions to proceed' });

        await pool.query(`UPDATE rental_orders SET status = 'cancelled' WHERE id = ?`, [id]);

        res.status(200).json({ message: 'Order cancelled successfully' });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

/**
 * Returns a whole order — increments stock for EVERY line item.
 */
const returnOrder = async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [orderRows] = await connection.query(
            `SELECT * FROM rental_orders WHERE id = ? AND status IN ('approved', 'overdue')`,
            [id]
        );
        if (orderRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ message: 'Returnable order not found' });
        }

        const [items] = await connection.query(`SELECT * FROM rental_items WHERE order_id = ?`, [id]);

        for (const item of items) {
            await connection.query(
                `UPDATE equipment SET quantity_available = quantity_available + ? WHERE id = ?`,
                [item.quantity, item.equipment_id]
            );
        }

        await connection.query(
            `UPDATE rental_orders SET status = 'returned', returned_at = NOW() WHERE id = ?`,
            [id]
        );

        await connection.commit();
        res.status(200).json({ message: 'Order returned successfully' });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({ message: 'Server error', error: err.message });
    } finally {
        connection.release();
    }
};

module.exports = { createOrder, getAllOrders, approveOrder, rejectOrder, cancelOrder, returnOrder };
