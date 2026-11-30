
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const db = require("./db");
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

// =====================================
// HOME PAGE
// =====================================

app.get("/", (req, res) => {
    res.sendFile(__dirname + "/public/index.html");
});

// =====================================
// DATABASE TEST
// =====================================

app.get("/db-test", (req, res) => {
    db.query("SELECT DATABASE() AS database_name", (err, result) => {
        if (err) {
            return res.status(500).json({
                message: "Database connection failed",
                error: err.message
            });
        }

        res.json({
            message: "Database connected successfully!",
            database: result[0].database_name
        });
    });
});

// =====================================
// GET ALL SEATS
// =====================================

app.get("/api/seats", (req, res) => {
    db.query("SELECT * FROM seats ORDER BY seat_id", (err, results) => {
        if (err) {
            return res.status(500).json({
                message: "Unable to fetch seats",
                error: err.message
            });
        }

        res.json(results);
    });
});

// =====================================
// PASSENGER REGISTRATION
// =====================================

app.post("/api/register", (req, res) => {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({
            message: "All fields are required"
        });
    }

    const sql = `
        INSERT INTO users (name, email, password)
        VALUES (?, ?, ?)
    `;

    db.query(sql, [name, email, password], (err, result) => {
        if (err) {
            return res.status(
                err.code === "ER_DUP_ENTRY" ? 409 : 500
            ).json({
                message: err.code === "ER_DUP_ENTRY"
                    ? "Email is already registered"
                    : "Registration failed",
                error: err.message
            });
        }

        res.status(201).json({
            message: "Passenger registered successfully",
            user_id: result.insertId
        });
    });
});

// =====================================
// BOOK A BUS SEAT
// =====================================

app.post("/api/book", (req, res) => {
    const { user_id, seat_id } = req.body;

    if (!user_id || !seat_id) {
        return res.status(400).json({
            message: "User ID and Seat ID are required"
        });
    }

    db.beginTransaction(err => {
        if (err) {
            return res.status(500).json({
                message: "Transaction failed",
                error: err.message
            });
        }

        db.query(
            "SELECT status FROM seats WHERE seat_id = ? FOR UPDATE",
            [seat_id],
            (err, seats) => {
                if (err || seats.length === 0) {
                    return db.rollback(() => {
                        res.status(err ? 500 : 404).json({
                            message: err ? "Unable to check seat" : "Seat not found"
                        });
                    });
                }

                if (seats[0].status !== "AVAILABLE") {
                    return db.rollback(() => {
                        res.status(409).json({
                            message: "Seat is already booked"
                        });
                    });
                }

                db.query(
                    `INSERT INTO bookings
                     (user_id, seat_id, booking_status)
                     VALUES (?, ?, 'ACTIVE')`,
                    [user_id, seat_id],
                    (err, result) => {
                        if (err) {
                            return db.rollback(() => {
                                res.status(500).json({
                                    message: "Booking failed",
                                    error: err.message
                                });
                            });
                        }

                        db.query(
                            "UPDATE seats SET status = 'BOOKED' WHERE seat_id = ?",
                            [seat_id],
                            err => {
                                if (err) {
                                    return db.rollback(() => {
                                        res.status(500).json({
                                            message: "Unable to update seat",
                                            error: err.message
                                        });
                                    });
                                }

                                db.commit(err => {
                                    if (err) {
                                        return db.rollback(() => {
                                            res.status(500).json({
                                                message: "Booking confirmation failed"
                                            });
                                        });
                                    }

                                    res.status(201).json({
                                        message: "Seat booked successfully!",
                                        booking_id: result.insertId,
                                        user_id,
                                        seat_id
                                    });
                                });
                            }
                        );
                    }
                );
            }
        );
    });
});

// =====================================
// UPI DEMO PAYMENT
// =====================================

app.post("/api/payment", (req, res) => {
    const { booking_id, user_id, upi_id } = req.body;

    if (!booking_id || !user_id || !upi_id) {
        return res.status(400).json({
            message: "Booking ID, User ID and UPI ID are required"
        });
    }

    const upiPattern = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/;

    if (!upiPattern.test(upi_id.trim())) {
        return res.status(400).json({
            message: "Please enter a valid UPI ID"
        });
    }

    db.beginTransaction(err => {
        if (err) {
            return res.status(500).json({
                message: "Payment transaction failed"
            });
        }

        const bookingSql = `
            SELECT
                b.booking_id,
                b.user_id,
                b.seat_id,
                b.booking_status,
                s.price,
                s.seat_number,
                s.seat_type
            FROM bookings b
            JOIN seats s ON b.seat_id = s.seat_id
            WHERE b.booking_id = ?
              AND b.user_id = ?
            FOR UPDATE
        `;

        db.query(bookingSql, [booking_id, user_id], (err, results) => {
            if (err) {
                return db.rollback(() => {
                    res.status(500).json({
                        message: "Unable to verify booking",
                        error: err.message
                    });
                });
            }

            if (results.length === 0) {
                return db.rollback(() => {
                    res.status(404).json({
                        message: "Booking not found"
                    });
                });
            }

            const booking = results[0];

            if (booking.booking_status !== "ACTIVE") {
                return db.rollback(() => {
                    res.status(409).json({
                        message: "This booking is not active"
                    });
                });
            }

            const amount = Number(booking.price);

            db.query(
                `SELECT payment_id FROM payments
                 WHERE booking_id = ?
                 AND payment_status = 'SUCCESS'
                 FOR UPDATE`,
                [booking_id],
                (err, existing) => {
                    if (err) {
                        return db.rollback(() => {
                            res.status(500).json({
                                message: "Payment verification failed"
                            });
                        });
                    }

                    if (existing.length > 0) {
                        return db.rollback(() => {
                            res.status(409).json({
                                message: "This booking is already paid"
                            });
                        });
                    }

                    const transactionRef =
                        "SNOVA-UPI-" + Date.now() + "-" +
                        Math.floor(Math.random() * 10000);

                    const paymentSql = `
                        INSERT INTO payments
                        (
                            booking_id,
                            amount,
                            payment_method,
                            payment_status,
                            transaction_ref,
                            upi_id
                        )
                        VALUES (?, ?, 'UPI', 'SUCCESS', ?, ?)
                    `;

                    db.query(
                        paymentSql,
                        [booking_id, amount, transactionRef, upi_id.trim()],
                        (err, paymentResult) => {
                            if (err) {
                                return db.rollback(() => {
                                    res.status(500).json({
                                        message: "Payment recording failed",
                                        error: err.message
                                    });
                                });
                            }

                            db.query(
                                `UPDATE bookings
                                 SET booking_status = 'CONFIRMED'
                                 WHERE booking_id = ?`,
                                [booking_id],
                                err => {
                                    if (err) {
                                        return db.rollback(() => {
                                            res.status(500).json({
                                                message: "Unable to confirm booking"
                                            });
                                        });
                                    }

                                    db.commit(err => {
                                        if (err) {
                                            return db.rollback(() => {
                                                res.status(500).json({
                                                    message: "Payment confirmation failed"
                                                });
                                            });
                                        }

                                        res.status(201).json({
                                            message: "UPI Demo Payment Successful!",
                                            payment_id: paymentResult.insertId,
                                            booking_id: booking.booking_id,
                                            user_id: booking.user_id,
                                            seat_id: booking.seat_id,
                                            seat_number: booking.seat_number,
                                            seat_type: booking.seat_type,
                                            amount,
                                            payment_method: "UPI",
                                            upi_id: upi_id.trim(),
                                            payment_status: "SUCCESS",
                                            transaction_id: transactionRef,
                                            payment_time: new Date()
                                        });
                                    });
                                }
                            );
                        }
                    );
                }
            );
        });
    });
});

// =====================================
// CANCEL UNPAID BOOKING
// =====================================

app.post("/api/bookings/:booking_id/cancel", (req, res) => {
    const bookingId = Number.parseInt(req.params.booking_id, 10);
    const userId = Number.parseInt(req.body.user_id, 10);

    if (
        !Number.isInteger(bookingId) || bookingId <= 0 ||
        !Number.isInteger(userId) || userId <= 0
    ) {
        return res.status(400).json({
            message: "Valid booking ID and user ID are required"
        });
    }

    db.beginTransaction(err => {
        if (err) {
            return res.status(500).json({
                message: "Cancellation transaction failed"
            });
        }

        const sql = `
            SELECT b.booking_id, b.user_id, b.seat_id,
                   b.booking_status
            FROM bookings b
            WHERE b.booking_id = ?
              AND b.user_id = ?
            FOR UPDATE
        `;

        db.query(sql, [bookingId, userId], (err, results) => {
            if (err) {
                return db.rollback(() => {
                    res.status(500).json({
                        message: "Unable to find booking",
                        error: err.message
                    });
                });
            }

            if (results.length === 0) {
                return db.rollback(() => {
                    res.status(404).json({
                        message: "Booking not found"
                    });
                });
            }

            const booking = results[0];

            if (booking.booking_status !== "ACTIVE") {
                return db.rollback(() => {
                    res.status(409).json({
                        message: "Only active unpaid bookings can be cancelled"
                    });
                });
            }

            db.query(
                `SELECT payment_id FROM payments
                 WHERE booking_id = ?
                 AND payment_status = 'SUCCESS'
                 FOR UPDATE`,
                [bookingId],
                (err, payments) => {
                    if (err) {
                        return db.rollback(() => {
                            res.status(500).json({
                                message: "Unable to verify payment"
                            });
                        });
                    }

                    if (payments.length > 0) {
                        return db.rollback(() => {
                            res.status(409).json({
                                message: "Paid bookings cannot be cancelled"
                            });
                        });
                    }

                    db.query(
                        `UPDATE bookings
                         SET booking_status = 'CANCELLED'
                         WHERE booking_id = ?`,
                        [bookingId],
                        err => {
                            if (err) {
                                return db.rollback(() => {
                                    res.status(500).json({
                                        message: "Unable to cancel booking"
                                    });
                                });
                            }

                            db.query(
                                `UPDATE seats
                                 SET status = 'AVAILABLE'
                                 WHERE seat_id = ?`,
                                [booking.seat_id],
                                err => {
                                    if (err) {
                                        return db.rollback(() => {
                                            res.status(500).json({
                                                message: "Unable to release seat"
                                            });
                                        });
                                    }

                                    db.commit(err => {
                                        if (err) {
                                            return db.rollback(() => {
                                                res.status(500).json({
                                                    message: "Cancellation failed"
                                                });
                                            });
                                        }

                                        res.json({
                                            message: "Booking cancelled successfully",
                                            booking_id: bookingId,
                                            booking_status: "CANCELLED"
                                        });
                                    });
                                }
                            );
                        }
                    );
                }
            );
        });
    });
});

// =====================================
// GET PAYMENT HISTORY
// =====================================

app.get("/api/payments/:user_id", (req, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
            message: "A valid user ID is required"
        });
    }

    const sql = `
        SELECT
            p.payment_id,
            p.booking_id,
            p.amount,
            p.payment_method,
            p.payment_status,
            p.transaction_ref,
            p.payment_time,
            p.upi_id,
            b.seat_id,
            s.seat_number,
            s.seat_type
        FROM payments p
        JOIN bookings b ON p.booking_id = b.booking_id
        JOIN seats s ON b.seat_id = s.seat_id
        WHERE b.user_id = ?
        ORDER BY p.payment_id DESC
    `;

    db.query(sql, [userId], (err, results) => {
        if (err) {
            return res.status(500).json({
                message: "Unable to fetch payment history",
                error: err.message
            });
        }

        res.json(results);
    });
});

// =====================================
// GET COMPLETE BOOKING HISTORY
// =====================================

app.get("/api/bookings/history/:user_id", (req, res) => {
    const userId = Number.parseInt(req.params.user_id, 10);

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
            message: "A valid user ID is required"
        });
    }

    const sql = `
        SELECT
            b.booking_id,
            b.user_id,
            u.name AS passenger_name,
            b.seat_id,
            s.seat_number,
            s.seat_type,
            s.price AS amount,

            COALESCE(p.payment_method, 'NOT PAID')
                AS payment_method,

            COALESCE(p.payment_status, 'PENDING')
                AS payment_status,

            p.upi_id,
            p.transaction_ref,
            p.payment_time,

            CASE
                WHEN b.booking_status = 'CANCELLED'
                    THEN 'CANCELLED'
                WHEN p.payment_status = 'SUCCESS'
                    THEN 'CONFIRMED'
                ELSE 'PAYMENT PENDING'
            END AS booking_status

        FROM bookings b
        JOIN users u ON u.user_id = b.user_id
        JOIN seats s ON s.seat_id = b.seat_id

        LEFT JOIN payments p
            ON p.payment_id = (
                SELECT MAX(p2.payment_id)
                FROM payments p2
                WHERE p2.booking_id = b.booking_id
            )

        WHERE b.user_id = ?
        ORDER BY b.booking_id DESC
    `;

    db.query(sql, [userId], (err, results) => {
        if (err) {
            return res.status(500).json({
                message: "Unable to fetch booking history",
                error: err.message
            });
        }

        res.json({
            message: "Booking history fetched successfully",
            total_bookings: results.length,
            bookings: results
        });
    });
});

// =====================================
// START SERVER
// =====================================

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
