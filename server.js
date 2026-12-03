
// ============================================
// SNOVA RIDE - BOOKING MANAGEMENT BACKEND
// Company requirements: G1 to G5
// ============================================

const path = require("path");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const db = require("./db");
const pool = db.promise();

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
    throw new Error("Set a private JWT_SECRET of at least 32 characters in .env");
}

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

// --------------------------------------------
// AUTHENTICATION
// --------------------------------------------

function authenticate(req, res, next) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ")
        ? header.slice(7)
        : null;

    if (!token) {
        return res.status(401).json({
            message: "Please log in"
        });
    }

    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch (error) {
        console.error("AUTH ERROR:", error.message);

        return res.status(401).json({
            message: "Session expired. Please log in again."
        });
    }
}

function organiserOnly(req, res, next) {
    if (req.user.role !== "ORGANISER") {
        return res.status(403).json({
            message: "Organiser permission required"
        });
    }
    next();
}

function makeToken(user) {
    return jwt.sign(
        {
            user_id: user.user_id,
            email: user.email,
            role: user.role
        },
        JWT_SECRET,
        { expiresIn: "12h" }
    );
}

function parseResponse(value) {
    if (!value) return null;
    return typeof value === "string" ? JSON.parse(value) : value;
}

// --------------------------------------------
// HEALTH CHECK
// --------------------------------------------

app.get("/api/health", async (req, res) => {
    try {
        const [rows] = await pool.query(
            "SELECT DATABASE() AS database_name"
        );

        res.json({
            status: "OK",
            database: rows[0].database_name
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// --------------------------------------------
// REGISTER
// --------------------------------------------

app.post("/api/register", async (req, res) => {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!name || !email || password.length < 8) {
        return res.status(400).json({
            message: "Enter your name, email and a password of at least 8 characters"
        });
    }

    try {
        const hash = await bcrypt.hash(password, 12);

        const [result] = await pool.query(
            `INSERT INTO users (name, email, password, role)
             VALUES (?, ?, ?, 'PASSENGER')`,
            [name, email, hash]
        );

        const user = {
            user_id: result.insertId,
            name,
            email,
            role: "PASSENGER"
        };

        res.status(201).json({
            message: "Account created successfully",
            user,
            token: makeToken(user)
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                message: "This email is already registered"
            });
        }

        res.status(500).json({ message: "Registration failed" });
    }
});

// --------------------------------------------
// LOGIN
// Upgrades old plain-text passwords to bcrypt
// after a successful first login.
// --------------------------------------------

app.post("/api/login", async (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    try {
        const [rows] = await pool.query(
            "SELECT * FROM users WHERE email = ?",
            [email]
        );

        if (!rows.length) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        const user = rows[0];
        const savedPassword = String(user.password);
        let valid = false;

        if (/^\$2[aby]\$/.test(savedPassword)) {
            valid = await bcrypt.compare(password, savedPassword);
        } else {
            valid = password === savedPassword;

            if (valid) {
                const hash = await bcrypt.hash(password, 12);
                await pool.query(
                    "UPDATE users SET password = ? WHERE user_id = ?",
                    [hash, user.user_id]
                );
            }
        }

        if (!valid) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        const safeUser = {
            user_id: user.user_id,
            name: user.name,
            email: user.email,
            role: user.role || "PASSENGER"
        };

        res.json({
            message: "Login successful",
            user: safeUser,
            token: makeToken(safeUser)
        });
    } catch (error) {
        console.error("Login error:", error.message);
        res.status(500).json({ message: "Login failed" });
    }
});

// --------------------------------------------
// CURRENT USER
// --------------------------------------------

app.get("/api/me", authenticate, async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT user_id, name, email, role
             FROM users WHERE user_id = ?`,
            [req.user.user_id]
        );

        if (!rows.length) {
            return res.status(404).json({ message: "User not found" });
        }

        res.json(rows[0]);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// --------------------------------------------
// HOLD EXPIRY
// Call only while the event row is locked.
// --------------------------------------------

async function expireHolds(connection, eventId) {
    const [holds] = await connection.query(
        `SELECT hold_id
         FROM seat_holds
         WHERE event_id = ?
           AND hold_status = 'ACTIVE'
           AND expires_at <= NOW()
         FOR UPDATE`,
        [eventId]
    );

    for (const hold of holds) {
        const [items] = await connection.query(
            `SELECT seat_id
             FROM seat_hold_items
             WHERE hold_id = ?
             FOR UPDATE`,
            [hold.hold_id]
        );

        let released = 0;

        for (const item of items) {
            const [result] = await connection.query(
                `UPDATE event_seats
                 SET seat_status = 'AVAILABLE'
                 WHERE event_id = ?
                   AND seat_id = ?
                   AND seat_status = 'HELD'`,
                [eventId, item.seat_id]
            );

            released += result.affectedRows;
        }

        if (released > 0) {
            await connection.query(
                `UPDATE events
                 SET available_seats = LEAST(capacity, available_seats + ?)
                 WHERE event_id = ?`,
                [released, eventId]
            );
        }

        await connection.query(
            `UPDATE seat_holds
             SET hold_status = 'EXPIRED'
             WHERE hold_id = ?`,
            [hold.hold_id]
        );

        // Keep hold items for audit/history.
    }
}

// --------------------------------------------
// BACKGROUND EXPIRY WORKER
// --------------------------------------------

let expiryWorkerRunning = false;

async function sweepExpiredHolds() {
    if (expiryWorkerRunning) return;
    expiryWorkerRunning = true;

    let connection;

    try {
        connection = await pool.getConnection();

        const [events] = await connection.query(
            `SELECT event_id FROM events
             WHERE event_status = 'ACTIVE'`
        );

        for (const event of events) {
            await connection.beginTransaction();

            try {
                await connection.query(
                    `SELECT event_id FROM events
                     WHERE event_id = ? FOR UPDATE`,
                    [event.event_id]
                );

                await expireHolds(connection, event.event_id);
                await connection.commit();
            } catch (error) {
                await connection.rollback();
                console.error("Expiry error:", error.message);
            }
        }
    } catch (error) {
        console.error("Expiry worker error:", error.message);
    } finally {
        if (connection) connection.release();
        expiryWorkerRunning = false;
    }
}

const expiryTimer = setInterval(sweepExpiredHolds, 10000);
if (expiryTimer.unref) expiryTimer.unref();

// --------------------------------------------
// CREATE EVENT
// Organiser only. Creates exactly capacity seats.
// --------------------------------------------

app.post(
    "/api/events",
    authenticate,
    organiserOnly,
    async (req, res) => {
        const eventName = String(req.body.event_name || "").trim();
        const eventType = String(req.body.event_type || "BUS").trim();
        const capacity = Number(req.body.capacity);
        const seatPrice = Number(req.body.seat_price || 0);

        if (
            !eventName ||
            !Number.isInteger(capacity) ||
            capacity < 1 ||
            capacity > 5000 ||
            !Number.isFinite(seatPrice) ||
            seatPrice < 0
        ) {
            return res.status(400).json({
                message: "Enter a valid event name, capacity and seat price"
            });
        }

        let connection;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [eventResult] = await connection.query(
                `INSERT INTO events
                 (event_name, event_type, capacity, available_seats, event_status)
                 VALUES (?, ?, ?, ?, 'ACTIVE')`,
                [eventName, eventType, capacity, capacity]
            );

            const eventId = eventResult.insertId;

            for (let i = 1; i <= capacity; i++) {
                const seatNumber =
                    `EV${eventId}-${String(i).padStart(4, "0")}`;

                const [seatResult] = await connection.query(
                    `INSERT INTO seats
                     (seat_number, seat_type, price, status)
                     VALUES (?, 'STANDARD', ?, 'AVAILABLE')`,
                    [seatNumber, seatPrice]
                );

                await connection.query(
                    `INSERT INTO event_seats
                     (event_id, seat_id, seat_status)
                     VALUES (?, ?, 'AVAILABLE')`,
                    [eventId, seatResult.insertId]
                );
            }

            await connection.commit();

            res.status(201).json({
                message: "Event created successfully",
                event_id: eventId,
                event_name: eventName,
                capacity,
                available_seats: capacity
            });
        } catch (error) {
            if (connection) await connection.rollback();
            console.error("Create event error:", error.message);
            res.status(500).json({ message: "Unable to create event" });
        } finally {
            if (connection) connection.release();
        }
    }
);

// --------------------------------------------
// BROWSE EVENTS
// --------------------------------------------

app.get("/api/events", authenticate, async (req, res) => {
    try {
        await sweepExpiredHolds();

        const [events] = await pool.query(
            `SELECT event_id, event_name, event_type,
                    capacity, available_seats, event_status
             FROM events
             WHERE event_status = 'ACTIVE'
             ORDER BY event_id DESC`
        );

        res.json(events);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// --------------------------------------------
// EVENT SEAT AVAILABILITY
// --------------------------------------------

app.get(
    "/api/events/:eventId/seats",
    authenticate,
    async (req, res) => {
        const eventId = Number(req.params.eventId);
        let connection;

        if (!Number.isInteger(eventId) || eventId <= 0) {
            return res.status(400).json({ message: "Invalid event ID" });
        }

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [events] = await connection.query(
                `SELECT event_id FROM events
                 WHERE event_id = ? FOR UPDATE`,
                [eventId]
            );

            if (!events.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Event not found" });
            }

            await expireHolds(connection, eventId);

            const [rows] = await connection.query(
                `SELECT es.seat_id, s.seat_number,
                        s.seat_type, s.price, es.seat_status
                 FROM event_seats es
                 JOIN seats s ON s.seat_id = es.seat_id
                 WHERE es.event_id = ?
                 ORDER BY es.event_seat_id`,
                [eventId]
            );

            await connection.commit();
            res.json(rows);
        } catch (error) {
            if (connection) await connection.rollback();
            res.status(500).json({ message: error.message });
        } finally {
            if (connection) connection.release();
        }
    }
);

// --------------------------------------------
// CREATE TEMPORARY HOLD - G1 AND G2
// --------------------------------------------

app.post(
    "/api/events/:eventId/holds",
    authenticate,
    async (req, res) => {
        const eventId = Number(req.params.eventId);
        const seatIds = req.body.seat_ids;

        if (
            !Number.isInteger(eventId) ||
            !Array.isArray(seatIds) ||
            seatIds.length < 1 ||
            seatIds.length > 100
        ) {
            return res.status(400).json({
                message: "Select between 1 and 100 seats"
            });
        }

        const ids = seatIds.map(Number);

        if (
            ids.some(id => !Number.isInteger(id) || id <= 0) ||
            new Set(ids).size !== ids.length
        ) {
            return res.status(400).json({
                message: "Invalid or duplicate seat IDs"
            });
        }

        let connection;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            // Serializes all inventory changes for this event.
            const [events] = await connection.query(
                `SELECT * FROM events
                 WHERE event_id = ?
                   AND event_status = 'ACTIVE'
                 FOR UPDATE`,
                [eventId]
            );

            if (!events.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Event not found" });
            }

            await expireHolds(connection, eventId);

            const [seats] = await connection.query(
                `SELECT seat_id, seat_status
                 FROM event_seats
                 WHERE event_id = ?
                   AND seat_id IN (?)
                 FOR UPDATE`,
                [eventId, ids]
            );

            if (seats.length !== ids.length) {
                await connection.rollback();
                return res.status(400).json({
                    message: "Some selected seats do not belong to this event"
                });
            }

            if (seats.some(seat => seat.seat_status !== "AVAILABLE")) {
                await connection.rollback();
                return res.status(409).json({
                    message: "One or more selected seats are no longer available"
                });
            }

            if (Number(events[0].available_seats) < ids.length) {
                await connection.rollback();
                return res.status(409).json({
                    message: "Not enough seats are available"
                });
            }

            const [holdResult] = await connection.query(
                `INSERT INTO seat_holds
                 (event_id, user_id, hold_status, expires_at)
                 VALUES (?, ?, 'ACTIVE', DATE_ADD(NOW(), INTERVAL 2 MINUTE))`,
                [eventId, req.user.user_id]
            );

            const holdId = holdResult.insertId;

            for (const seatId of ids) {
                const [update] = await connection.query(
                    `UPDATE event_seats
                     SET seat_status = 'HELD'
                     WHERE event_id = ?
                       AND seat_id = ?
                       AND seat_status = 'AVAILABLE'`,
                    [eventId, seatId]
                );

                if (update.affectedRows !== 1) {
                    throw new Error("Seat allocation conflict");
                }

                await connection.query(
                    `INSERT INTO seat_hold_items
                     (hold_id, event_id, seat_id)
                     VALUES (?, ?, ?)`,
                    [holdId, eventId, seatId]
                );
            }

            await connection.query(
                `UPDATE events
                 SET available_seats = available_seats - ?
                 WHERE event_id = ?`,
                [ids.length, eventId]
            );

            const [holdRows] = await connection.query(
                `SELECT expires_at FROM seat_holds
                 WHERE hold_id = ?`,
                [holdId]
            );

            await connection.commit();

            res.status(201).json({
                message: "Seats held for two minutes",
                hold_id: holdId,
                expires_at: holdRows[0].expires_at,
                seat_ids: ids
            });
        } catch (error) {
            if (connection) await connection.rollback();
            console.error("Hold error:", error.message);
            res.status(409).json({ message: error.message });
        } finally {
            if (connection) connection.release();
        }
    }
);

// --------------------------------------------
// CANCEL HOLD - RELEASE TEMPORARY SEATS
// --------------------------------------------

app.post(
    "/api/holds/:holdId/cancel",
    authenticate,
    async (req, res) => {
        const holdId = Number(req.params.holdId);
        let connection;

        if (!Number.isInteger(holdId) || holdId <= 0) {
            return res.status(400).json({
                message: "Invalid hold ID"
            });
        }

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            // Find the hold belonging to this user
            const [initialHold] = await connection.query(
                `SELECT event_id
                 FROM seat_holds
                 WHERE hold_id = ? AND user_id = ?`,
                [holdId, req.user.user_id]
            );

            if (!initialHold.length) {
                await connection.rollback();
                return res.status(404).json({
                    message: "Hold not found"
                });
            }

            const eventId = initialHold[0].event_id;

            // Lock event first to protect inventory
            await connection.query(
                `SELECT event_id
                 FROM events
                 WHERE event_id = ?
                 FOR UPDATE`,
                [eventId]
            );

            const [holds] = await connection.query(
                `SELECT *
                 FROM seat_holds
                 WHERE hold_id = ? AND user_id = ?
                 FOR UPDATE`,
                [holdId, req.user.user_id]
            );

            if (!holds.length) {
                await connection.rollback();
                return res.status(404).json({
                    message: "Hold not found"
                });
            }

            // Already cancelled: return success without releasing twice
            if (holds[0].hold_status === "CANCELLED") {
                await connection.commit();
                return res.json({
                    message: "Hold already cancelled",
                    hold_id: holdId,
                    seats_released: 0
                });
            }

            if (holds[0].hold_status !== "ACTIVE") {
                await connection.rollback();
                return res.status(409).json({
                    message: "This hold is no longer active"
                });
            }

            // Expire any holds whose two-minute timer has ended
            await expireHolds(connection, eventId);

            const [currentHold] = await connection.query(
                `SELECT hold_status
                 FROM seat_holds
                 WHERE hold_id = ?
                 FOR UPDATE`,
                [holdId]
            );

            if (
                !currentHold.length ||
                currentHold[0].hold_status !== "ACTIVE"
            ) {
                await connection.commit();
                return res.status(409).json({
                    message: "This hold has expired. Seats have been released."
                });
            }

            // Get seats belonging to this hold
            const [items] = await connection.query(
                `SELECT seat_id
                 FROM seat_hold_items
                 WHERE hold_id = ?
                 FOR UPDATE`,
                [holdId]
            );

            let released = 0;

            for (const item of items) {
                const [update] = await connection.query(
                    `UPDATE event_seats
                     SET seat_status = 'AVAILABLE'
                     WHERE event_id = ?
                       AND seat_id = ?
                       AND seat_status = 'HELD'`,
                    [eventId, item.seat_id]
                );

                if (update.affectedRows !== 1) {
                    throw new Error(
                        "Seat inventory mismatch. Please reconcile inventory."
                    );
                }

                await connection.query(
                    `UPDATE seats
                     SET status = 'AVAILABLE'
                     WHERE seat_id = ?`,
                    [item.seat_id]
                );

                released++;
            }

            // Mark hold as cancelled
            const [cancelResult] = await connection.query(
                `UPDATE seat_holds
                 SET hold_status = 'CANCELLED'
                 WHERE hold_id = ?
                   AND user_id = ?
                   AND hold_status = 'ACTIVE'`,
                [holdId, req.user.user_id]
            );

            if (cancelResult.affectedRows !== 1) {
                throw new Error("Unable to cancel this hold");
            }

            // Restore available seat count
            if (released > 0) {
                await connection.query(
                    `UPDATE events
                     SET available_seats =
                         LEAST(capacity, available_seats + ?)
                     WHERE event_id = ?`,
                    [released, eventId]
                );
            }

            await connection.commit();

            return res.json({
                message: "Hold cancelled successfully",
                hold_id: holdId,
                seats_released: released
            });

        } catch (error) {
            if (connection) {
                await connection.rollback();
            }

            console.error("Cancel hold error:", error.message);

            return res.status(500).json({
                message: "Failed to cancel hold",
                detail: error.message
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
);
// --------------------------------------------
// CONFIRM HOLD - G3 IDEMPOTENCY
// --------------------------------------------

app.post(
    "/api/holds/:holdId/confirm",
    authenticate,
    async (req, res) => {
        const holdId = Number(req.params.holdId);
        const key = String(
            req.headers["idempotency-key"] || ""
        ).trim();

        if (
            !Number.isInteger(holdId) ||
            holdId <= 0 ||
            key.length < 8 ||
            key.length > 100
        ) {
            return res.status(400).json({
                message: "A valid hold ID and Idempotency-Key are required"
            });
        }

        const upiId = String(req.body.upi_id || "").trim();
        const upiPattern = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
        if (!upiPattern.test(upiId)) {
            return res.status(400).json({
                message: "Enter a valid UPI ID for the demo payment"
            });
        }

        let connection;

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            // Read event ID, then lock event before changing inventory.
            const [initialHold] = await connection.query(
                `SELECT event_id FROM seat_holds
                 WHERE hold_id = ? AND user_id = ?`,
                [holdId, req.user.user_id]
            );

            if (!initialHold.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Hold not found" });
            }

            const eventId = initialHold[0].event_id;

            await connection.query(
                `SELECT event_id FROM events
                 WHERE event_id = ? FOR UPDATE`,
                [eventId]
            );

            // Check after event lock so concurrent retries see stored result.
            const [previous] = await connection.query(
                `SELECT hold_id, booking_id, response_data
                 FROM booking_idempotency
                 WHERE user_id = ? AND idempotency_key = ?
                 FOR UPDATE`,
                [req.user.user_id, key]
            );

            if (previous.length) {
                if (Number(previous[0].hold_id) !== holdId) {
                    await connection.rollback();
                    return res.status(409).json({
                        message: "This idempotency key belongs to another hold"
                    });
                }

                const saved = parseResponse(previous[0].response_data);

                if (saved) {
                    await connection.commit();
                    return res.json({ ...saved, repeated: true });
                }

                await connection.rollback();
                return res.status(409).json({
                    message: "Confirmation is already being processed"
                });
            }

            await expireHolds(connection, eventId);

            const [holds] = await connection.query(
                `SELECT * FROM seat_holds
                 WHERE hold_id = ? AND user_id = ?
                 FOR UPDATE`,
                [holdId, req.user.user_id]
            );

            if (
                !holds.length ||
                holds[0].hold_status !== "ACTIVE" ||
                new Date(holds[0].expires_at).getTime() <= Date.now()
            ) {
                await connection.rollback();
                return res.status(409).json({
                    message: "This hold has expired or is no longer active"
                });
            }

            const [items] = await connection.query(
                `SELECT hi.seat_id, s.seat_number, s.price
                 FROM seat_hold_items hi
                 JOIN seats s ON s.seat_id = hi.seat_id
                 JOIN event_seats es
                   ON es.event_id = hi.event_id
                  AND es.seat_id = hi.seat_id
                 WHERE hi.hold_id = ?
                   AND es.seat_status = 'HELD'
                 FOR UPDATE`,
                [holdId]
            );

            if (!items.length) {
                await connection.rollback();
                return res.status(409).json({
                    message: "No held seats are available to confirm"
                });
            }

            const total = items.reduce(
                (sum, item) => sum + Number(item.price),
                0
            );

            const [groupResult] = await connection.query(
                `INSERT INTO booking_groups
                 (user_id, total_amount, booking_status)
                 VALUES (?, ?, 'CONFIRMED')`,
                [req.user.user_id, total]
            );

            const groupId = groupResult.insertId;
            const bookingIds = [];

            for (const item of items) {
                const [bookingResult] = await connection.query(
                    `INSERT INTO bookings
                     (user_id, seat_id, booking_status, group_id)
                     VALUES (?, ?, 'CONFIRMED', ?)`,
                    [req.user.user_id, item.seat_id, groupId]
                );

                bookingIds.push(bookingResult.insertId);

                const [seatUpdate] = await connection.query(
                    `UPDATE event_seats
                     SET seat_status = 'BOOKED'
                     WHERE event_id = ?
                       AND seat_id = ?
                       AND seat_status = 'HELD'`,
                    [eventId, item.seat_id]
                );

                if (seatUpdate.affectedRows !== 1) {
                    throw new Error("Seat confirmation conflict");
                }

                await connection.query(
                    `UPDATE seats SET status = 'BOOKED'
                     WHERE seat_id = ?`,
                    [item.seat_id]
                );
            }

            // Demo payment record only; no real UPI transfer is initiated.
            const transactionRef = `SNOVA-DEMO-${holdId}-${Date.now()}`;

            await connection.query(
                `INSERT INTO payments
                 (booking_id, group_id, amount, payment_method,
                  payment_status, transaction_ref, upi_id)
                 VALUES (?, ?, ?, 'UPI', 'SUCCESS', ?, ?)`,
                [bookingIds[0], groupId, total, transactionRef, upiId]
            );

            await connection.query(
                `UPDATE seat_holds
                 SET hold_status = 'CONFIRMED'
                 WHERE hold_id = ?`,
                [holdId]
            );

            const responseData = {
                message: "Booking confirmed successfully",
                group_id: groupId,
                booking_ids: bookingIds,
                seat_numbers: items.map(item => item.seat_number),
                total_amount: total,
                payment_status: "SUCCESS",
                payment_method: "UPI",
                upi_id: upiId,
                transaction_ref: transactionRef
            };

            await connection.query(
                `INSERT INTO booking_idempotency
                 (user_id, idempotency_key, hold_id, booking_id, response_data)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    req.user.user_id,
                    key,
                    holdId,
                    bookingIds[0],
                    JSON.stringify(responseData)
                ]
            );

            await connection.commit();
            res.status(201).json(responseData);
        } catch (error) {
            if (connection) await connection.rollback();
            console.error("Confirmation error:", error.message);

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    message: "Duplicate confirmation. Retry using the same key."
                });
            }

            res.status(500).json({ message: "Booking confirmation failed" });
        } finally {
            if (connection) connection.release();
        }
    }
);

// --------------------------------------------
// MY BOOKINGS
// --------------------------------------------



app.get("/api/my-bookings", authenticate, async (req, res) => {
    try {
        const [holds] = await pool.query(
            `SELECT h.hold_id, h.event_id, e.event_name,
                    h.hold_status, h.expires_at,
                    GROUP_CONCAT(s.seat_number ORDER BY s.seat_number) AS seats
             FROM seat_holds h
             JOIN events e ON e.event_id = h.event_id
             LEFT JOIN seat_hold_items hi ON hi.hold_id = h.hold_id
             LEFT JOIN seats s ON s.seat_id = hi.seat_id
             WHERE h.user_id = ?
             GROUP BY h.hold_id, h.event_id, e.event_name,
                      h.hold_status, h.expires_at
             ORDER BY h.hold_id DESC`,
            [req.user.user_id]
        );

        // Fetch bookings without the payment subquery.
        const [bookings] = await pool.query(
            `SELECT b.booking_id, b.group_id, b.booking_status,
                    b.booking_time, s.seat_number, s.price
             FROM bookings b
             JOIN seats s ON s.seat_id = b.seat_id
             WHERE b.user_id = ?
             ORDER BY b.booking_id DESC`,
            [req.user.user_id]
        );

        // Fetch related payments separately.
        if (bookings.length > 0) {
            const bookingIds = bookings.map(b => b.booking_id);
            const groupIds = [
                ...new Set(
                    bookings
                        .map(b => b.group_id)
                        .filter(id => id !== null)
                )
            ];

            let payments = [];

            if (groupIds.length > 0) {
                const [rows] = await pool.query(
                    `SELECT payment_id, booking_id, group_id,
                            payment_status, payment_method,
                            transaction_ref, upi_id
                     FROM payments
                     WHERE booking_id IN (?)
                        OR group_id IN (?)
                     ORDER BY payment_id DESC`,
                    [bookingIds, groupIds]
                );
                payments = rows;
            } else {
                const [rows] = await pool.query(
                    `SELECT payment_id, booking_id, group_id,
                            payment_status, payment_method,
                            transaction_ref, upi_id
                     FROM payments
                     WHERE booking_id IN (?)
                     ORDER BY payment_id DESC`,
                    [bookingIds]
                );
                payments = rows;
            }

            // Attach the latest matching payment to each booking.
            for (const booking of bookings) {
                const payment = payments.find(p =>
                    Number(p.booking_id) === Number(booking.booking_id) ||
                    (
                        booking.group_id !== null &&
                        Number(p.group_id) === Number(booking.group_id)
                    )
                );

                booking.payment_status = payment?.payment_status || null;
                booking.payment_method = payment?.payment_method || null;
                booking.transaction_ref = payment?.transaction_ref || null;
                booking.upi_id = payment?.upi_id || null;
            }
        }

        res.json({ holds, bookings });

    } catch (error) {
        console.error("My bookings error:", error.message);
        res.status(500).json({ message: error.message });
    }
});



// --------------------------------------------
// CANCEL OWN BOOKING - G4
// --------------------------------------------

app.post(
    "/api/bookings/:bookingId/cancel",
    authenticate,
    async (req, res) => {
        const bookingId = Number(req.params.bookingId);
        let connection;

        if (!Number.isInteger(bookingId) || bookingId <= 0) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [initial] = await connection.query(
                `SELECT b.booking_id, es.event_id
                 FROM bookings b
                 LEFT JOIN event_seats es ON es.seat_id = b.seat_id
                 WHERE b.booking_id = ? AND b.user_id = ?`,
                [bookingId, req.user.user_id]
            );

            if (!initial.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Booking not found" });
            }

            const eventId = initial[0].event_id;

            if (eventId) {
                await connection.query(
                    `SELECT event_id FROM events
                     WHERE event_id = ? FOR UPDATE`,
                    [eventId]
                );
            }

            const [rows] = await connection.query(
                `SELECT * FROM bookings
                 WHERE booking_id = ? AND user_id = ?
                 FOR UPDATE`,
                [bookingId, req.user.user_id]
            );

            if (!rows.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Booking not found" });
            }

            const booking = rows[0];

            if (
                !["CONFIRMED", "ACTIVE"].includes(
                    String(booking.booking_status).toUpperCase()
                )
            ) {
                await connection.rollback();
                return res.status(409).json({
                    message: "This booking is already cancelled or inactive"
                });
            }

            if (eventId) {
                const [seatUpdate] = await connection.query(
                    `UPDATE event_seats
                     SET seat_status = 'AVAILABLE'
                     WHERE event_id = ?
                       AND seat_id = ?
                       AND seat_status = 'BOOKED'`,
                    [eventId, booking.seat_id]
                );

                if (seatUpdate.affectedRows === 1) {
                    await connection.query(
                        `UPDATE events
                         SET available_seats = LEAST(capacity, available_seats + 1)
                         WHERE event_id = ?`,
                        [eventId]
                    );
                }
            }

            await connection.query(
                `UPDATE seats SET status = 'AVAILABLE'
                 WHERE seat_id = ?`,
                [booking.seat_id]
            );

            await connection.query(
                `UPDATE bookings SET booking_status = 'CANCELLED'
                 WHERE booking_id = ?`,
                [bookingId]
            );

            if (booking.group_id) {
                const [remaining] = await connection.query(
                    `SELECT COUNT(*) AS total
                     FROM bookings
                     WHERE group_id = ?
                       AND booking_status IN ('CONFIRMED', 'ACTIVE')`,
                    [booking.group_id]
                );

                if (Number(remaining[0].total) === 0) {
                    await connection.query(
                        `UPDATE booking_groups
                         SET booking_status = 'CANCELLED'
                         WHERE group_id = ?`,
                        [booking.group_id]
                    );
                }
            }

            await connection.commit();

            res.json({
                message: "Booking cancelled and inventory released",
                booking_id: bookingId,
                note: "This endpoint does not process payment refunds."
            });
        } catch (error) {
            if (connection) await connection.rollback();
            res.status(500).json({ message: error.message });
        } finally {
            if (connection) connection.release();
        }
    }
);


// --------------------------------------------
// CANCEL ENTIRE OWN BOOKING GROUP
// --------------------------------------------

app.post(
    "/api/groups/:groupId/cancel",
    authenticate,
    async (req, res) => {
        const groupId = Number(req.params.groupId);
        let connection;

        if (!Number.isInteger(groupId) || groupId <= 0) {
            return res.status(400).json({ message: "Invalid booking group ID" });
        }

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [groupRows] = await connection.query(
                `SELECT * FROM booking_groups
                 WHERE group_id = ? AND user_id = ?
                 FOR UPDATE`,
                [groupId, req.user.user_id]
            );

            if (!groupRows.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Booking group not found" });
            }

            const [bookings] = await connection.query(
                `SELECT b.booking_id, b.seat_id, b.booking_status,
                        es.event_id
                 FROM bookings b
                 LEFT JOIN event_seats es ON es.seat_id = b.seat_id
                 WHERE b.group_id = ? AND b.user_id = ?
                 ORDER BY es.event_id`,
                [groupId, req.user.user_id]
            );

            const eventIds = [
                ...new Set(bookings.map(b => b.event_id).filter(Boolean))
            ].sort((a, b) => a - b);

            for (const eventId of eventIds) {
                await connection.query(
                    "SELECT event_id FROM events WHERE event_id = ? FOR UPDATE",
                    [eventId]
                );
            }

            let released = 0;

            for (const booking of bookings) {
                if (
                    !["CONFIRMED", "ACTIVE"].includes(
                        String(booking.booking_status).toUpperCase()
                    )
                ) continue;

                if (booking.event_id) {
                    const [update] = await connection.query(
                        `UPDATE event_seats
                         SET seat_status = 'AVAILABLE'
                         WHERE event_id = ?
                           AND seat_id = ?
                           AND seat_status = 'BOOKED'`,
                        [booking.event_id, booking.seat_id]
                    );

                    if (update.affectedRows === 1) {
                        released += 1;

                        await connection.query(
                            `UPDATE events
                             SET available_seats = LEAST(capacity, available_seats + 1)
                             WHERE event_id = ?`,
                            [booking.event_id]
                        );
                    } else {
                        throw new Error(
                            `Inventory mismatch for seat ${booking.seat_id}`
                        );
                    }
                }

                await connection.query(
                    `UPDATE seats SET status = 'AVAILABLE'
                     WHERE seat_id = ?`,
                    [booking.seat_id]
                );

                await connection.query(
                    `UPDATE bookings SET booking_status = 'CANCELLED'
                     WHERE booking_id = ?`,
                    [booking.booking_id]
                );
            }

            await connection.query(
                `UPDATE booking_groups SET booking_status = 'CANCELLED'
                 WHERE group_id = ?`,
                [groupId]
            );

            await connection.commit();

            res.json({
                message: "Booking group cancelled",
                seats_released: released,
                note: "This endpoint does not process payment refunds."
            });
        } catch (error) {
            if (connection) await connection.rollback();
            console.error("Group cancellation error:", error.message);
            res.status(500).json({ message: error.message });
        } finally {
            if (connection) connection.release();
        }
    }
);

// --------------------------------------------
// INVENTORY RECONCILIATION - G5
// Organiser only. Repairs event available count.
// --------------------------------------------

app.post(
    "/api/events/:eventId/reconcile",
    authenticate,
    organiserOnly,
    async (req, res) => {
        const eventId = Number(req.params.eventId);
        let connection;

        if (!Number.isInteger(eventId) || eventId <= 0) {
            return res.status(400).json({ message: "Invalid event ID" });
        }

        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();

            const [events] = await connection.query(
                `SELECT * FROM events
                 WHERE event_id = ? FOR UPDATE`,
                [eventId]
            );

            if (!events.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Event not found" });
            }

            await expireHolds(connection, eventId);

            const [counts] = await connection.query(
                `SELECT
                    COUNT(*) AS seat_count,
                    COALESCE(SUM(seat_status = 'AVAILABLE'), 0) AS available,
                    COALESCE(SUM(seat_status = 'HELD'), 0) AS held,
                    COALESCE(SUM(seat_status = 'BOOKED'), 0) AS booked
                 FROM event_seats
                 WHERE event_id = ?`,
                [eventId]
            );

            const row = counts[0];
            const seatCount = Number(row.seat_count);
            const available = Number(row.available);
            const held = Number(row.held);
            const booked = Number(row.booked);
            const capacity = Number(events[0].capacity);

            const inventoryMatchesCapacity = seatCount === capacity;
            const expectedAvailable = seatCount - held - booked;

            if (
                expectedAvailable < 0 ||
                available !== expectedAvailable
            ) {
                throw new Error(
                    "Seat status data is inconsistent; manual review required"
                );
            }

            // Do not silently repair an event with missing or extra seat rows.
            if (!inventoryMatchesCapacity) {
                throw new Error(
                    "Seat count does not match event capacity; manual review required"
                );
            }

            // Repair the cached available count from actual seat inventory.
            await connection.query(
                `UPDATE events SET available_seats = ?
                 WHERE event_id = ?`,
                [available, eventId]
            );

            await connection.commit();

            res.json({
                event_id: eventId,
                capacity,
                actual_seat_count: seatCount,
                active_holds: held,
                confirmed_bookings: booked,
                available,
                formula: "available = capacity - active_holds - confirmed_bookings",
                inventory_matches_capacity: inventoryMatchesCapacity,
                consistent: true,
                repaired_available_count: available
            });
        } catch (error) {
            if (connection) await connection.rollback();
            console.error("Reconciliation error:", error.message);
            res.status(500).json({
                message: "Reconciliation could not complete",
                detail: error.message
            });
        } finally {
            if (connection) connection.release();
        }
    }
);

// --------------------------------------------
// LEGACY SEAT API
// --------------------------------------------

app.get("/api/seats", async (req, res) => {
    try {
        const [rows] = await pool.query(
            "SELECT * FROM seats ORDER BY seat_id"
        );
        res.json(rows);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// --------------------------------------------
// START SERVER
// --------------------------------------------

app.listen(PORT, () => {
    console.log("-------------------------------------");
    console.log("SNOVA RIDE SERVER STARTED");
    console.log(`http://localhost:${PORT}`);
    console.log("-------------------------------------");
});
