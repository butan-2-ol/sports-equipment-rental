const { pool } = require('../config/db');

/**
 * One consolidated dashboard-stats endpoint — a handful of small queries
 * run together so the frontend gets everything it needs in one call
 * instead of five separate requests.
 */
const getDashboardSummary = async (req, res) => {
    try {
        // Counts by order status
        const [statusCounts] = await pool.query(
            `SELECT status, COUNT(*) AS count FROM rental_orders GROUP BY status`
        );

        // Most-rented equipment — summed across all non-rejected/cancelled orders
        const [topEquipment] = await pool.query(
            `SELECT e.id, e.name, SUM(ri.quantity) AS total_rented
             FROM rental_items ri
             JOIN equipment e ON e.id = ri.equipment_id
             JOIN rental_orders o ON o.id = ri.order_id
             WHERE o.status NOT IN ('rejected', 'cancelled')
             GROUP BY e.id, e.name
             ORDER BY total_rented DESC
             LIMIT 5`
        );

        // Low-stock equipment — anything at or below 20% of its total (and not zero/inactive)
        const [lowStock] = await pool.query(
            `SELECT id, name, quantity_available, quantity_total
             FROM equipment
             WHERE is_active = TRUE AND quantity_total > 0
               AND quantity_available <= quantity_total * 0.2
             ORDER BY quantity_available ASC`
        );

        // Simple totals
        const [[{ total_equipment }]] = await pool.query(
            `SELECT COUNT(*) AS total_equipment FROM equipment WHERE is_active = TRUE`
        );
        const [[{ total_users }]] = await pool.query(
            `SELECT COUNT(*) AS total_users FROM users WHERE is_active = TRUE`
        );

        // Reshape statusCounts array into a flat object for easy frontend use
        const statusMap = {};
        statusCounts.forEach(row => { statusMap[row.status] = row.count; });

        res.status(200).json({
            message: 'Dashboard summary retrieved successfully',
            summary: {
                ordersByStatus: statusMap,
                topEquipment,
                lowStock,
                totalEquipment: total_equipment,
                totalUsers: total_users,
            }
        });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

module.exports = { getDashboardSummary };
