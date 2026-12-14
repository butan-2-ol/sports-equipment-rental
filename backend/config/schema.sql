
-- Sports Equipment Rental System

/*
DROP TABLE IF EXISTS notifications_log;
DROP TABLE IF EXISTS rental_items;
DROP TABLE IF EXISTS rental_orders;
DROP TABLE IF EXISTS equipment;
DROP TABLE IF EXISTS equipment_categories;
DROP TABLE IF EXISTS users;
*/

-- =========================================
-- Users
-- =========================================
CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'staff', 'renter') NOT NULL DEFAULT 'renter',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL DEFAULT NULL
);


-- Equipment Categories

CREATE TABLE equipment_categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =========================================
-- Equipment
-- quantity_total / quantity_available are maintained together:
--   - set equal on creation
--   - both incremented together on restock
--   - quantity_available alone decremented on order approval,
--     incremented alone on order return
-- =========================================
CREATE TABLE equipment (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    condition_status ENUM('new', 'good', 'fair', 'needs_repair', 'retired') NOT NULL DEFAULT 'good',
    quantity_total INT NOT NULL DEFAULT 0,
    quantity_available INT NOT NULL DEFAULT 0,
    image_url VARCHAR(255),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL DEFAULT NULL,
    CONSTRAINT fk_equipment_category FOREIGN KEY (category_id)
        REFERENCES equipment_categories(id)
);

-- =========================================
-- Rental Orders
-- One row per "checkout" — status and timing live here, at the ORDER
-- level, so approving/rejecting/returning always acts on the whole
-- order at once (whole-order accountability; no partial returns).
-- =========================================
CREATE TABLE rental_orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    status ENUM('pending', 'approved', 'rejected', 'returned', 'overdue', 'cancelled')
        NOT NULL DEFAULT 'pending',
    requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    approved_by INT NULL,
    approved_at TIMESTAMP NULL DEFAULT NULL,
    due_date DATE NULL,
    returned_at TIMESTAMP NULL DEFAULT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_order_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT fk_order_approver FOREIGN KEY (approved_by) REFERENCES users(id)
);

-- =========================================
-- Rental Items (line items within an order)
-- One row per equipment type within an order — this is what enables
-- the cart: a single order can contain multiple different equipment
-- items, each with its own quantity. No status of its own; status is
-- tracked once, on the parent order.
-- =========================================
CREATE TABLE rental_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    equipment_id INT NOT NULL,
    quantity INT NOT NULL,
    CONSTRAINT fk_item_order FOREIGN KEY (order_id) REFERENCES rental_orders(id),
    CONSTRAINT fk_item_equipment FOREIGN KEY (equipment_id) REFERENCES equipment(id)
);

-- Notifications Log

CREATE TABLE notifications_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    order_id INT NULL,
    type ENUM('request_confirmation', 'approval', 'rejection', 'due_reminder', 'overdue_alert')
        NOT NULL,
    channel ENUM('email') NOT NULL DEFAULT 'email',
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status ENUM('sent', 'failed') NOT NULL DEFAULT 'sent',
    CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT fk_notif_order FOREIGN KEY (order_id) REFERENCES rental_orders(id)
);