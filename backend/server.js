require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');

const { testConnection } = require('./config/db');
const { verifyMailer } = require('./config/mailer');
const { generalLimiter } = require('./middleware/rateLimiters');
const { errorHandler, notFound } = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const equipmentRoutes = require('./routes/equipmentRoutes');
const rentalOrderRoutes = require('./routes/rentalOrderRoutes')
const categoryRoutes = require('./routes/categoryRoutes');
const reportRoutes = require('./routes/reportRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

//Core middleware
app.use(cors({ origin: process.env.FRONTEND_URL || '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === 'development' ? 'dev' : 'combined'));
app.use(generalLimiter);

//Health check
app.get('/api/health', (req, res) => {
    res.json({ success: true, message: 'Sports Equipment Rental API is running' });
});

//Routes
app.use('/api/auth', authRoutes);
app.use('/api/equipment', equipmentRoutes);
app.use('/api/orders', rentalOrderRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/reports', reportRoutes);

//404 error handling
app.use(notFound);
app.use(errorHandler);

app.listen(PORT, async () => {
    console.log(`Server running on port ${PORT}`);
    await testConnection();
    await verifyMailer();
});
