// Global error handler — catches anything passed to next(err) so no
// request ever hangs silently (matches the "never swallow errors" lesson).
function errorHandler(err, req, res, next) {
    console.error('Unhandled error:', err);

    const statusCode = err.statusCode || 500;
    const message = err.message || 'Internal server error';

    res.status(statusCode).json({
        success: false,
        message,
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    });
}

// 404 handler for unmatched routes
function notFound(req, res) {
    res.status(404).json({ success: false, message: 'Route not found' });
}

module.exports = { errorHandler, notFound };
