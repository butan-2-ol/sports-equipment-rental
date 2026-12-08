const nodemailer = require('nodemailer');
require('dotenv').config();

const transporter = nodemailer.createTransport({
    host: process.env.MAIL_HOST,
    port: Number(process.env.MAIL_PORT) || 587,
    secure: false, // true for port 465, false for 587 (STARTTLS)
    auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASSWORD,
    },
});

async function verifyMailer() {
    try {
        await transporter.verify();
        console.log('✅ Mail server ready (Nodemailer)');
    } catch (err) {
        console.error('❌ Mail server connection failed:', err.message);
    }
}

/**
 * Send an email and log the outcome. Caller is responsible for writing
 * to notifications_log so there's an audit trail of what was sent.
 */
async function sendMail({ to, subject, html }) {
    try {
        const info = await transporter.sendMail({
            from: process.env.MAIL_FROM,
            to,
            subject,
            html,
        });
        return { success: true, messageId: info.messageId };
    } catch (err) {
        console.error('Email send failed:', err.message);
        return { success: false, error: err.message };
    }
}

module.exports = { transporter, verifyMailer, sendMail };
