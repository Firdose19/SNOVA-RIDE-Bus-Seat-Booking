const express = require("express");
const cors = require("cors");
require("dotenv").config();

const db = require("./db");
const app = express();
const promiseDb = db.promise();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

// HOME PAGE
app.get("/", (req, res) => {
    res.sendFile(__dirname + "/public/index.html");
});

// DATABASE TEST
app.get("/db-test", async (req, res) => {
    try {
        const [rows] = await promiseDb.query(
            "SELECT DATABASE() AS database_name"
        );

        res.json({
            message: "Database connected successfully!",
            database: rows[0].database_name
        });
    } catch (err) {
        res.status(500).json({
            message: "Database connection failed",
            error: err.message
        });
    }
});

// GET ALL SEATS
app.get("/api/seats", async (req, res) => {
    try {
        const [rows] = await promiseDb.query(
            "SELECT * FROM seats ORDER BY seat_id"
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({
            message: "Unable to fetch seats",
            error: err.message
        });
    }
});

// ACCOUNT REGISTRATION
app.post("/api/register", async (req, res) => {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({
            message: "All fields are required"
        });
    }

    try {
        const [result] = await promiseDb.query(
            `INSERT INTO users (name, email, password)
             VALUES (?, ?, ?)`,
            [name.trim(), email.trim(), password]
        );

        res.status(201).json({
            message: "Account registered successfully",
            user_id: result.insertId
        });
    } catch (err) {
        res.status(err.code === "ER_DUP_ENTRY" ? 409 : 500).json({
            message: err.code === "ER_DUP_ENTRY"
                ? "Email is already registered"
                : "Registration failed",
            error: err.message
        });
    }
});

// ==========================================
// MULTIPLE PASSENGER BOOKING
// ==========================================

app.post("/api/book", async (req, res) => {
    const userId = Number(req.body.user_id);
    const passengers = req.body.passengers;

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
            message: "Valid user ID is required"
        });
    }

    if (!Array.isArray(passengers) || passengers.length === 0) {
        return res.status(400).json({
            message: "Please select seats and enter passenger details"
        });
    }

    if (passengers.length > 40) {
        return res.status(400).json({
            message: "Maximum 40 seats can be booked"
        });
    }

    const seatIds = [];

    for (const p of passengers) {
        const seatId = Number(p.seat_id);
        const name = String(p.passenger_name || "").trim();
        const age = Number(p.age);
        const gender = String(p.gender || "").trim();

        if (
            !Number.isInteger(seatId) || seatId <= 0 ||
            !name || name.length > 100 ||
            !Number.isInteger(age) || age < 1 || age > 120 ||
            !["Male", "Female", "Other"].includes(gender)
        ) {
            return res.status(400).json({
                message: "Enter valid name, age, gender and seat for every passenger"
            });
        }

        seatIds.push(seatId);
    }

    if (new Set(seatIds).size !== seatIds.length) {
        return res.status(400).json({
            message: "Each passenger must have a different seat"
        });
    }

    let connection;

    try {
        connection = await promiseDb.getConnection();
        await connection.beginTransaction();

        const [users] = await connection.query(
            "SELECT user_id FROM users WHERE user_id = ?",
            [userId]
        );

        if (users.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                message: "User account not found"
            });
        }

        const [seats] = await connection.query(
            `SELECT seat_id, seat_number, seat_type, price, status
             FROM seats
             WHERE seat_id IN (?)
             FOR UPDATE`,
            [seatIds]
        );

        if (seats.length !== seatIds.length) {
            await connection.rollback();
            return res.status(404).json({
                message: "Some selected seats were not found"
            });
        }

        const seatMap = new Map(
            seats.map(s => [Number(s.seat_id), s])
        );

        const unavailable = seats.filter(
            s => String(s.status).toUpperCase() !== "AVAILABLE"
        );

        if (unavailable.length > 0) {
            await connection.rollback();
            return res.status(409).json({
                message: "Some selected seats are already booked"
            });
        }

        const totalAmount = passengers.reduce((total, p) => {
            return total + Number(seatMap.get(Number(p.seat_id)).price);
        }, 0);

        // CREATE GROUP BOOKING
        const [groupResult] = await connection.query(
            `INSERT INTO booking_groups
             (user_id, total_amount, booking_status)
             VALUES (?, ?, 'ACTIVE')`,
            [userId, totalAmount]
        );

        const groupId = groupResult.insertId;
        const createdBookings = [];

        // SAVE EACH PASSENGER AND SEAT
        for (const p of passengers) {
            const seat = seatMap.get(Number(p.seat_id));

            const [bookingResult] = await connection.query(
                `INSERT INTO bookings
                 (user_id, seat_id, booking_status, group_id)
                 VALUES (?, ?, 'ACTIVE', ?)`,
                [userId, p.seat_id, groupId]
            );

            const bookingId = bookingResult.insertId;

            await connection.query(
                `INSERT INTO booking_passengers
                 (booking_id, passenger_name, age, gender)
                 VALUES (?, ?, ?, ?)`,
                [
                    bookingId,
                    p.passenger_name.trim(),
                    Number(p.age),
                    p.gender
                ]
            );

            await connection.query(
                "UPDATE seats SET status = 'BOOKED' WHERE seat_id = ?",
                [p.seat_id]
            );

            createdBookings.push({
                booking_id: bookingId,
                seat_id: Number(p.seat_id),
                seat_number: seat.seat_number,
                seat_type: seat.seat_type,
                passenger_name: p.passenger_name.trim(),
                age: Number(p.age),
                gender: p.gender,
                amount: Number(seat.price)
            });
        }

        await connection.commit();

        res.status(201).json({
            message: "Group booking created successfully",
            group_id: groupId,
            user_id: userId,
            total_seats: createdBookings.length,
            total_amount: totalAmount,
            bookings: createdBookings
        });

    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (_) {}
        }

        console.error("Booking error:", err);

        res.status(500).json({
            message: "Booking failed",
            error: err.message
        });
    } finally {
        if (connection) connection.release();
    }
});

// ==========================================
// ONE UPI PAYMENT FOR ALL PASSENGERS
// ==========================================

app.post("/api/payment", async (req, res) => {
    const groupId = Number(req.body.group_id);
    const userId = Number(req.body.user_id);
    const upiId = String(req.body.upi_id || "").trim();

    const upiPattern = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/;

    if (
        !Number.isInteger(groupId) || groupId <= 0 ||
        !Number.isInteger(userId) || userId <= 0 ||
        !upiPattern.test(upiId)
    ) {
        return res.status(400).json({
            message: "Enter valid booking details and UPI ID"
        });
    }

    let connection;

    try {
        connection = await promiseDb.getConnection();
        await connection.beginTransaction();

        const [groups] = await connection.query(
            `SELECT * FROM booking_groups
             WHERE group_id = ? AND user_id = ?
             FOR UPDATE`,
            [groupId, userId]
        );

        if (groups.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                message: "Group booking not found"
            });
        }

        const group = groups[0];

        if (group.booking_status !== "ACTIVE") {
            await connection.rollback();
            return res.status(409).json({
                message: "This booking is not awaiting payment"
            });
        }

        const [existingPayments] = await connection.query(
            `SELECT payment_id FROM payments
             WHERE group_id = ? AND payment_status = 'SUCCESS'
             FOR UPDATE`,
            [groupId]
        );

        if (existingPayments.length > 0) {
            await connection.rollback();
            return res.status(409).json({
                message: "This booking is already paid"
            });
        }

        const [bookings] = await connection.query(
            `SELECT
                b.booking_id,
                b.seat_id,
                s.seat_number,
                s.seat_type,
                s.price,
                bp.passenger_name,
                bp.age,
                bp.gender
             FROM bookings b
             JOIN seats s ON s.seat_id = b.seat_id
             LEFT JOIN booking_passengers bp
                ON bp.booking_id = b.booking_id
             WHERE b.group_id = ?
             AND b.user_id = ?
             ORDER BY b.booking_id`,
            [groupId, userId]
        );

        if (bookings.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                message: "No bookings found"
            });
        }

        const amount = Number(group.total_amount);

        const transactionRef =
            "SNOVA-UPI-" + Date.now() + "-" +
            Math.floor(Math.random() * 10000);

        // ONE PAYMENT RECORD FOR THE ENTIRE GROUP
        const [paymentResult] = await connection.query(
            `INSERT INTO payments
             (
                booking_id,
                group_id,
                amount,
                payment_method,
                payment_status,
                transaction_ref,
                upi_id
             )
             VALUES (?, ?, ?, 'UPI', 'SUCCESS', ?, ?)`,
            [
                bookings[0].booking_id,
                groupId,
                amount,
                transactionRef,
                upiId
            ]
        );

        await connection.query(
            `UPDATE bookings
             SET booking_status = 'CONFIRMED'
             WHERE group_id = ?`,
            [groupId]
        );

        await connection.query(
            `UPDATE booking_groups
             SET booking_status = 'CONFIRMED'
             WHERE group_id = ?`,
            [groupId]
        );

        await connection.commit();

        res.status(201).json({
            message: "UPI demo payment successful",
            payment_id: paymentResult.insertId,
            group_id: groupId,
            user_id: userId,
            bookings: bookings.map(b => ({
                booking_id: b.booking_id,
                seat_number: b.seat_number,
                seat_type: b.seat_type,
                passenger_name: b.passenger_name,
                age: b.age,
                gender: b.gender,
                amount: Number(b.price)
            })),
            total_seats: bookings.length,
            amount: amount,
            payment_method: "UPI",
            upi_id: upiId,
            payment_status: "SUCCESS",
            transaction_id: transactionRef,
            payment_time: new Date()
        });

    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (_) {}
        }

        console.error("Payment error:", err);

        res.status(500).json({
            message: "Payment failed",
            error: err.message
        });
    } finally {
        if (connection) connection.release();
    }
});

// ==========================================
// CANCEL GROUP BOOKING
// ==========================================

app.post("/api/groups/:group_id/cancel", async (req, res) => {
    const groupId = Number(req.params.group_id);
    const userId = Number(req.body.user_id);

    if (
        !Number.isInteger(groupId) || groupId <= 0 ||
        !Number.isInteger(userId) || userId <= 0
    ) {
        return res.status(400).json({
            message: "Valid group ID and user ID are required"
        });
    }

    let connection;

    try {
        connection = await promiseDb.getConnection();
        await connection.beginTransaction();

        const [groups] = await connection.query(
            `SELECT * FROM booking_groups
             WHERE group_id = ? AND user_id = ?
             FOR UPDATE`,
            [groupId, userId]
        );

        if (groups.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                message: "Booking not found"
            });
        }

        if (groups[0].booking_status !== "ACTIVE") {
            await connection.rollback();
            return res.status(409).json({
                message: "Only unpaid bookings can be cancelled"
            });
        }

        const [payments] = await connection.query(
            `SELECT payment_id FROM payments
             WHERE group_id = ? AND payment_status = 'SUCCESS'
             FOR UPDATE`,
            [groupId]
        );

        if (payments.length > 0) {
            await connection.rollback();
            return res.status(409).json({
                message: "Paid bookings cannot be cancelled"
            });
        }

        const [bookings] = await connection.query(
            "SELECT seat_id FROM bookings WHERE group_id = ?",
            [groupId]
        );

        await connection.query(
            `UPDATE bookings
             SET booking_status = 'CANCELLED'
             WHERE group_id = ?`,
            [groupId]
        );

        for (const b of bookings) {
            await connection.query(
                "UPDATE seats SET status = 'AVAILABLE' WHERE seat_id = ?",
                [b.seat_id]
            );
        }

        await connection.query(
            `UPDATE booking_groups
             SET booking_status = 'CANCELLED'
             WHERE group_id = ?`,
            [groupId]
        );

        await connection.commit();

        res.json({
            message: "Group booking cancelled successfully",
            group_id: groupId,
            released_seats: bookings.length
        });

    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (_) {}
        }

        res.status(500).json({
            message: "Cancellation failed",
            error: err.message
        });
    } finally {
        if (connection) connection.release();
    }
});

// ==========================================
// BOOKING HISTORY
// ==========================================

app.get("/api/bookings/history/:user_id", async (req, res) => {
    const userId = Number(req.params.user_id);

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
            message: "Valid user ID is required"
        });
    }

    try {
        const [rows] = await promiseDb.query(
            `SELECT
                b.booking_id,
                b.group_id,
                b.user_id,
                u.name AS account_holder,
                COALESCE(bp.passenger_name, u.name) AS passenger_name,
                bp.age,
                bp.gender,
                b.seat_id,
                s.seat_number,
                s.seat_type,
                s.price AS amount,
                COALESCE(p.payment_method, 'NOT PAID') AS payment_method,
                COALESCE(p.payment_status, 'PENDING') AS payment_status,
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
             LEFT JOIN booking_passengers bp
                ON bp.booking_id = b.booking_id
             LEFT JOIN payments p ON (
                (b.group_id IS NOT NULL AND p.group_id = b.group_id)
                OR
                (b.group_id IS NULL AND p.booking_id = b.booking_id)
             )
             WHERE b.user_id = ?
             ORDER BY b.booking_id DESC`,
            [userId]
        );

        res.json({
            message: "Booking history fetched successfully",
            total_bookings: rows.length,
            bookings: rows
        });

    } catch (err) {
        res.status(500).json({
            message: "Unable to fetch booking history",
            error: err.message
        });
    }
});

// ==========================================
// PAYMENT HISTORY
// ==========================================

app.get("/api/payments/:user_id", async (req, res) => {
    const userId = Number(req.params.user_id);

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
            message: "Valid user ID is required"
        });
    }

    try {
        const [rows] = await promiseDb.query(
            `SELECT DISTINCT
                p.payment_id,
                p.booking_id,
                p.group_id,
                p.amount,
                p.payment_method,
                p.payment_status,
                p.transaction_ref,
                p.payment_time,
                p.upi_id
             FROM payments p
             LEFT JOIN booking_groups g
                ON g.group_id = p.group_id
             LEFT JOIN bookings b
                ON b.booking_id = p.booking_id
             WHERE g.user_id = ?
                OR (p.group_id IS NULL AND b.user_id = ?)
             ORDER BY p.payment_id DESC`,
            [userId, userId]
        );

        res.json(rows);

    } catch (err) {
        res.status(500).json({
            message: "Unable to fetch payment history",
            error: err.message
        });
    }
});

// START SERVER
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});