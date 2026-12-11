const { pool } = require('../config/db');
const { sendMail } = require('../config/mailer');

const newRental = async (req, res) => {
    const { equipment_id, quantity, notes } = req.body;

    try {
        if (!equipment_id || !quantity)
            return res.status(400).json({ message: 'Please fill out the required options to proceed' });

        const [equipmentRows] = await pool.query(
            `SELECT quantity_available FROM equipment WHERE id = ? AND is_active = TRUE`,
            [equipment_id]
        );

        if (equipmentRows.length === 0)
            return res.status(404).json({ message: 'Equipment not found, pls add equipment to proceed' });

        if (equipmentRows[0].quantity_available < quantity)
            return res.status(400).json({ message: 'Insufficient quantity to proceed, top up to continue' });

        const [newRental] = await pool.query(
            `INSERT INTO rentals (user_id, equipment_id, quantity, notes) VALUES (?, ?, ?, ?)`,
            [req.user.id, equipment_id, quantity, notes]
        );

        const emailResult = await sendMail({
            to: req.user.email,
            subject: 'Rental Request Received',
            html: `<p>Hi ${req.user.full_name},</p>
                   <p>We've received your request to rent <strong>${quantity}</strong> unit(s) of equipment (ID: ${equipment_id}). 
                   An admin will review it shortly.</p>`
        });

        await pool.query(
            `INSERT INTO notifications_log (user_id, rental_id, type, channel, status)
             VALUES (?, ?, 'request_confirmation', 'email', ?)`,
            [req.user.id, newRental.insertId, emailResult.success ? 'sent' : 'failed']
        );

        res.status(201).json({
            message: 'New rental created successfully',
            newRental
        });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

const getAllRentals = async (req, res) => {
    try {
        let query = `SELECT * FROM rentals`;
        let params = [];

        if (req.user.role === 'renter') {
            query += ` WHERE user_id = ?`;
            params.push(req.user.id);
        }

        const [allRentals] = await pool.query(query, params);

        if (allRentals.length === 0) return res.status(200).json({ message: 'No rental found pls add to view them', allRentals });

        res.status(200).json({
            message: 'All rentals found successfully',
            allRentals
        });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

const approveRental = async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [rentalRows] = await connection.query(
            `SELECT * FROM rentals WHERE id = ? AND status = 'pending'`,
            [id]
        );

        if (rentalRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ message: 'Pending rental not found' });
        }

        const rental = rentalRows[0];

        const [equipmentRows] = await connection.query(
            `SELECT quantity_available FROM equipment WHERE id = ?`,
            [rental.equipment_id]
        );

        if (equipmentRows[0].quantity_available < rental.quantity) {
            await connection.rollback();
            return res.status(400).json({ message: 'Insufficient equipment quantity to proceed' });
        }

        await connection.query(
            `UPDATE equipment SET quantity_available = quantity_available - ? WHERE id = ?`,
            [rental.quantity, rental.equipment_id]
        );

        await connection.query(
            `UPDATE rentals SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?`,
            [req.user.id, id]
        );

        const [userRows] = await connection.query(
            `SELECT email, full_name FROM users WHERE id = ?`,
            [rental.user_id]
        );
        const renter = userRows[0];

        const emailResult = await sendMail({
            to: renter.email,
            subject: 'Your Rental Has Been Approved',
            html: `<p>Hi ${renter.full_name},</p>
                   <p>Your request to rent <strong>${rental.quantity}</strong> unit(s) of equipment (ID: ${rental.equipment_id}) has been approved.</p>`
        });

        await connection.query(
            `INSERT INTO notifications_log (user_id, rental_id, type, channel, status)
             VALUES (?, ?, 'approval', 'email', ?)`,
            [rental.user_id, rental.id, emailResult.success ? 'sent' : 'failed']
        );

        await connection.commit();
        res.status(200).json({ message: 'Rental approved successfully' });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({ message: 'Server error', error: err.message });
    } finally {
        connection.release();
    }
};

const rejectRental = async (req, res) => {
    const { id } = req.params;

    try {
        const [fetchRental] = await pool.query(
            `SELECT * FROM rentals WHERE id = ? AND status = 'pending'`,
            [id]
        );

        if (fetchRental.length === 0) return res.status(404).json({ message: 'Rental not found' });

        const rental = fetchRental[0];

        const [rejectResult] = await pool.query(
            `UPDATE rentals SET status = 'rejected' WHERE id = ? AND status = 'pending'`,
            [id]
        );

        if (rejectResult.affectedRows === 0) return res.status(404).json({ message: 'Rental rejection unsuccessful' });

        const [userRows] = await pool.query(
            `SELECT email, full_name FROM users WHERE id = ?`,
            [rental.user_id]
        );
        const renter = userRows[0];

        const emailResult = await sendMail({
            to: renter.email,
            subject: 'Your Rental Request Was Declined',
            html: `<p>Hi ${renter.full_name},</p>
                   <p>Unfortunately, your request to rent <strong>${rental.quantity}</strong> unit(s) of equipment (ID: ${rental.equipment_id}) was declined.</p>`
        });

        await pool.query(
            `INSERT INTO notifications_log (user_id, rental_id, type, channel, status)
             VALUES (?, ?, 'rejection', 'email', ?)`,
            [rental.user_id, rental.id, emailResult.success ? 'sent' : 'failed']
        );

        res.status(200).json({ message: 'Rental rejected successfully' });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

const cancelRental = async (req, res) => {
    const { id } = req.params;

    try {
        const [fetchRental] = await pool.query(
            `SELECT * FROM rentals WHERE id = ? AND status = 'pending'`,
            [id]
        );

        if (fetchRental.length === 0) return res.status(404).json({ message: 'Rental not found' });

        const rental = fetchRental[0];

        if (req.user.id !== rental.user_id)
            return res.status(403).json({ message: 'Insufficient permissions to proceed' });

        const [cancelResult] = await pool.query(
            `UPDATE rentals SET status = 'cancelled' WHERE id = ?`,
            [id]
        );

        res.status(200).json({
            message: 'Rental cancelled successfully',
            cancelResult
        });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

const returnRental = async (req, res) => {
    const { id } = req.params;
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [rentalRows] = await connection.query(
            `SELECT * FROM rentals WHERE id = ? AND status IN ('approved', 'overdue')`,
            [id]
        );

        if (rentalRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ message: 'Returnable rental not found' });
        }

        const rental = rentalRows[0];

        await connection.query(
            `UPDATE equipment SET quantity_available = quantity_available + ? WHERE id = ?`,
            [rental.quantity, rental.equipment_id]
        );

        await connection.query(
            `UPDATE rentals SET status = 'returned', returned_at = NOW() WHERE id = ?`,
            [id]
        );

        await connection.commit();
        res.status(200).json({ message: 'Rental returned successfully' });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({ message: 'Server error', error: err.message });
    } finally {
        connection.release();
    }
};

module.exports = { newRental, getAllRentals, approveRental, rejectRental, cancelRental, returnRental };
