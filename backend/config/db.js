const mysql = require('mysql2/promise');
require('dotenv').config();

// Connection pool — reused across all queries instead of opening a new
// connection per request (matches the pooling pattern used in other projects)
const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    // alwaysdata sometimes needs this depending on plan/config;
    // uncomment if you hit SSL connection errors
    // ssl: { rejectUnauthorized: false }
});

// Quick sanity check you can call on server startup
async function testConnection() {
    try {
        const connection = await pool.getConnection();
        console.log('✅ Database connected successfully (alwaysdata MySQL)');
        connection.release();
    } catch (err) {
        console.error('❌ Database connection failed:', err.message);
        console.error('   Check DB_HOST/DB_USER/DB_PASSWORD/DB_NAME in .env');
        console.error('   and confirm alwaysdata allows external connections from your IP.');
    }
}

module.exports = { pool, testConnection };
