
// ============================================
// SNOVA RIDE - COMPANY REQUIREMENTS FRONTEND
// ============================================

const API = "";

let token = localStorage.getItem("snova_token") || "";
let currentUser = JSON.parse(localStorage.getItem("snova_user") || "null");
let events = [];
let currentEventId = null;
let seats = [];
let selectedSeats = [];
let activeHold = null;
let holdTimer = null;
let pendingHoldTotal = 0;

const $ = id => document.getElementById(id);

async function api(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(API + path, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.message || "Request failed");
    }

    return data;
}

function saveSession(data) {
    token = data.token;
    currentUser = data.user;

    localStorage.setItem("snova_token", token);
    localStorage.setItem("snova_user", JSON.stringify(currentUser));

    localStorage.removeItem("snova_user_id");
    localStorage.removeItem("snova_user_name");

    renderAccount();
}

function logout() {
    token = "";
    currentUser = null;

    localStorage.removeItem("snova_token");
    localStorage.removeItem("snova_user");

    selectedSeats = [];
    activeHold = null;

    if (holdTimer) clearInterval(holdTimer);

    renderAccount();
    showLogin();
}

function createAccountUI() {
    const header = document.querySelector(".topbar");

    if (!header || $("snovaAccountArea")) return;

    const area = document.createElement("div");
    area.id = "snovaAccountArea";
    area.style.cssText =
        "display:flex;gap:10px;align-items:center;flex-wrap:wrap";

    header.appendChild(area);

    const eventBar = document.createElement("section");
    eventBar.id = "snovaEventBar";
    eventBar.style.cssText =
        "background:white;padding:18px;border-radius:14px;margin-bottom:20px;display:flex;gap:12px;align-items:center;flex-wrap:wrap";

    eventBar.innerHTML = `
        <strong>Available Events</strong>
        <select id="eventSelector"
            style="padding:10px;border:1px solid #ccd6e5;border-radius:8px">
            <option value="">Select an event</option>
        </select>
        <button id="refreshEvents"
            style="padding:10px 15px;border:0;border-radius:8px;background:#2864df;color:white">
            Refresh
        </button>
        <span id="eventAvailability" style="color:#64748b"></span>
    `;

    const main = document.querySelector(".main-content");
    main.insertBefore(eventBar, $("dashboard"));

    $("eventSelector").addEventListener("change", async event => {
        currentEventId = Number(event.target.value) || null;
        selectedSeats = [];
        await loadEventSeats();
    });

    $("refreshEvents").addEventListener("click", loadEvents);

    const holdPanel = document.createElement("section");
    holdPanel.id = "holdPanel";
    holdPanel.style.cssText =
        "display:none;background:#eaf3ff;padding:18px;border-radius:12px;margin:15px 0;";

    holdPanel.innerHTML = `
        <strong id="holdMessage">Seats temporarily held</strong>
        <p id="holdCountdown" style="margin:8px 0;color:#2057bd"></p>
        <button id="confirmHold"
            style="padding:11px 16px;background:#087f5b;color:white;border:0;border-radius:8px">
            Confirm Booking
        </button>
        <button id="cancelHold"
            style="padding:11px 16px;background:#d94848;color:white;border:0;border-radius:8px">
            Cancel Hold
        </button>
    `;

    main.insertBefore(holdPanel, $("booking-section"));

    $("confirmHold").addEventListener("click", confirmHold);
    $("cancelHold").addEventListener("click", cancelHold);

    const history = document.createElement("section");
    history.id = "myBookingsSection";
    history.style.cssText =
        "background:white;border-radius:16px;padding:22px;margin-top:25px";

    history.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
            <h2>My Bookings</h2>
            <button id="refreshMyBookings"
                style="padding:9px 14px;border:0;border-radius:8px;background:#2864df;color:white">
                Refresh
            </button>
        </div>
        <div id="myBookingsList" style="margin-top:15px">
            Sign in to see your bookings.
        </div>
    `;

    main.appendChild(history);

    $("refreshMyBookings").addEventListener("click", loadMyBookings);

    // Connect the existing Passenger Records refresh button.
    if ($("refreshHistoryButton")) {
        $("refreshHistoryButton").addEventListener(
            "click",
            loadBookingHistory
        );
    }

    // Keep payment and ticket modals hidden until opened.
    if ($("paymentModal")) $("paymentModal").classList.remove("show");
    if ($("ticketModal")) $("ticketModal").classList.remove("show");
}

function renderAccount() {
    const area = $("snovaAccountArea");
    if (!area) return;

    area.innerHTML = "";

    if (!currentUser || !token) {
        area.innerHTML = `
            <button id="loginButton"
                style="padding:11px 18px;border:0;border-radius:8px;background:#2864df;color:white">
                Login
            </button>
            <button id="registerButton"
                style="padding:11px 18px;border:1px solid #2864df;border-radius:8px;background:white;color:#2864df">
                Sign Up
            </button>
        `;

        $("loginButton").addEventListener("click", showLogin);
        $("registerButton").addEventListener("click", showRegister);
        return;
    }

    area.innerHTML = `
        <span style="font-weight:700;color:#17243b">
            ${escapeHTML(currentUser.name)}
        </span>
        <button id="logoutButton"
            style="padding:10px 15px;border:0;border-radius:8px;background:#e8edf5;color:#17243b">
            Logout
        </button>
    `;

    $("logoutButton").addEventListener("click", logout);
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function showLogin() {
    showAccountForm("login");
}

function showRegister() {
    showAccountForm("register");
}

function showAccountForm(mode) {
    let modal = $("accountModal");

    if (!modal) {
        modal = document.createElement("div");
        modal.id = "accountModal";
        modal.style.cssText = `
            position:fixed;inset:0;background:#101f38bb;
            display:flex;align-items:center;justify-content:center;
            z-index:20000;padding:15px
        `;
        document.body.appendChild(modal);
    }

    const registering = mode === "register";

    modal.innerHTML = `
        <div style="background:white;padding:28px;border-radius:16px;width:100%;max-width:420px">
            <h2 style="margin-bottom:18px;color:#17243b">
                ${registering ? "Create your account" : "Welcome back"}
            </h2>

            ${registering ? `
                <label>Full name</label>
                <input id="accountName" maxlength="100"
                    style="${fieldStyle()}" placeholder="Your name">
            ` : ""}

            <label>Email address</label>
            <input id="accountEmail" type="email"
                style="${fieldStyle()}" placeholder="name@example.com">

            <label>Password</label>
            <input id="accountPassword" type="password"
                style="${fieldStyle()}" placeholder="At least 8 characters">

            <p id="accountError" style="color:#c62828;margin:10px 0"></p>

            <button id="accountSubmit"
                style="width:100%;padding:13px;background:#2864df;color:white;border:0;border-radius:8px;font-weight:bold">
                ${registering ? "Create Account" : "Login"}
            </button>

            <button id="accountSwitch"
                style="width:100%;padding:12px;background:white;border:0;color:#2864df">
                ${registering ? "Already registered? Login" : "New here? Create an account"}
            </button>

            <button id="accountClose"
                style="width:100%;padding:10px;background:white;border:0;color:#64748b">
                Close
            </button>
        </div>
    `;

    $("accountClose").onclick = () => modal.remove();

    $("accountSwitch").onclick = () => {
        registering ? showLogin() : showRegister();
    };

    $("accountSubmit").onclick = async () => {
        const name = registering ? $("accountName").value.trim() : "";
        const email = $("accountEmail").value.trim();
        const password = $("accountPassword").value;

        try {
            $("accountError").textContent = "";

            const data = await api(
                registering ? "/api/register" : "/api/login",
                {
                    method: "POST",
                    body: JSON.stringify({ name, email, password })
                }
            );

            saveSession(data);
            modal.remove();

            await loadEvents();
            await loadMyBookings();
            await loadBookingHistory();

        } catch (error) {
            $("accountError").textContent = error.message;
        }
    };
}

function fieldStyle() {
    return "display:block;width:100%;padding:12px;margin:8px 0 15px;border:1px solid #ccd6e5;border-radius:8px";
}

// --------------------------------------------
// EVENTS
// --------------------------------------------

async function loadEvents() {
    if (!token) return;

    try {
        events = await api("/api/events");

        const selector = $("eventSelector");
        selector.innerHTML = `<option value="">Select an event</option>`;

        events.forEach(event => {
            const option = document.createElement("option");
            option.value = event.event_id;
            option.textContent =
                `${event.event_name} — ${event.available_seats}/${event.capacity} available`;
            selector.appendChild(option);
        });

        if (events.length) {
            const existing = events.find(
                event => Number(event.event_id) === Number(currentEventId)
            );

            currentEventId = existing
                ? existing.event_id
                : events[0].event_id;

            selector.value = currentEventId;
            await loadEventSeats();
        } else {
            $("eventAvailability").textContent = "No active events";
        }
    } catch (error) {
        console.error(error);
        if (error.message.toLowerCase().includes("token")) logout();
    }
}

async function loadEventSeats() {
    if (!currentEventId || !token) return;

    try {
        const rows = await api(
            `/api/events/${currentEventId}/seats`
        );

        seats = rows.map(row => ({
            ...row,
            status: row.seat_status
        }));

        selectedSeats = selectedSeats.filter(selected =>
            seats.some(seat =>
                Number(seat.seat_id) === Number(selected.seat_id) &&
                seat.status === "AVAILABLE"
            )
        );

        displaySeats();
        updateDashboard();
        updateSelectionSummary();

        const event = events.find(
            item => Number(item.event_id) === Number(currentEventId)
        );

        if (event) {
            $("eventAvailability").textContent =
                `${event.available_seats} of ${event.capacity} seats available`;
        }
    } catch (error) {
        console.error(error);
        $("seatGrid").textContent = error.message;
    }
}

// --------------------------------------------
// SEAT DISPLAY
// --------------------------------------------

function displaySeats() {
    const grid = $("seatGrid");
    grid.innerHTML = "";

    for (let row = 1; row <= 10; row++) {
        const busRow = document.createElement("div");
        busRow.className = "bus-row";

        const left = document.createElement("div");
        left.className = "seat-pair";

        const right = document.createElement("div");
        right.className = "seat-pair";

        ["A", "B", "C", "D"].forEach(letter => {
            const seatNumber = `${row}${letter}`;
            const seat = seats.find(s => s.seat_number === seatNumber);

            if (!seat) return;

            const status = String(seat.status).toLowerCase();
            const selected = selectedSeats.some(
                s => Number(s.seat_id) === Number(seat.seat_id)
            );

            const button = document.createElement("button");
            button.type = "button";
            button.className = `seat ${status}`;

            if (selected) button.classList.add("selected");

            button.disabled =
                status !== "available" || Boolean(activeHold);

            button.innerHTML = `
                <strong>${escapeHTML(seat.seat_number)}</strong>
                <small>${escapeHTML(seat.seat_type || "")}</small>
                <span>₹${Number(seat.price).toFixed(0)}</span>
            `;

            button.onclick = () => selectSeat(seat);

            (letter === "A" || letter === "B" ? left : right)
                .appendChild(button);
        });

        busRow.append(left, right);
        grid.appendChild(busRow);
    }
}

function selectSeat(seat) {
    if (!currentUser || !token) {
        showLogin();
        return;
    }

    if (activeHold) {
        alert("Confirm or cancel your current hold first.");
        return;
    }

    const index = selectedSeats.findIndex(
        item => Number(item.seat_id) === Number(seat.seat_id)
    );

    if (index >= 0) {
        selectedSeats.splice(index, 1);
    } else {
        selectedSeats.push(seat);
    }

    displaySeats();
    updateDashboard();
    updateSelectionSummary();
}

function updateDashboard() {
    const available = seats.filter(s => s.status === "AVAILABLE").length;
    const booked = seats.filter(s => s.status === "BOOKED").length;
    const held = seats.filter(s => s.status === "HELD").length;

    $("totalSeats").textContent = seats.length;
    $("availableSeats").textContent = available;
    $("bookedSeats").textContent = booked + held;
    $("selectedSeats").textContent = selectedSeats.length;
}

function updateSelectionSummary() {
    const count = selectedSeats.length;
    const total = selectedSeats.reduce(
        (sum, seat) => sum + Number(seat.price), 0
    );

    $("selectedSeatName").textContent = count
        ? selectedSeats.map(s => s.seat_number).join(", ")
        : "None";

    $("selectedSeatType").textContent = count
        ? `${count} seat(s) selected`
        : "Choose seats to continue";

    $("seatPrice").textContent = count
        ? `₹${Number(selectedSeats[0].price).toFixed(2)}`
        : "₹0.00";

    $("totalPrice").textContent = `₹${total.toFixed(2)}`;

    $("bookButton").disabled = !count || Boolean(activeHold);
    $("bookButton").textContent = "Hold Selected Seats →";
}

// --------------------------------------------
// CREATE TEMPORARY HOLD
// --------------------------------------------

async function bookSeat() {
    if (!token || !currentUser) {
        showLogin();
        return;
    }

    if (!selectedSeats.length || activeHold) return;

    const button = $("bookButton");
    button.disabled = true;

    try {
        const result = await api(
            `/api/events/${currentEventId}/holds`,
            {
                method: "POST",
                body: JSON.stringify({
                    seat_ids: selectedSeats.map(s => Number(s.seat_id))
                })
            }
        );

        activeHold = result;
        pendingHoldTotal = selectedSeats.reduce(
            (sum, seat) => sum + Number(seat.price || 0), 0
        );
        selectedSeats = [];

        $("holdPanel").style.display = "block";
        $("holdMessage").textContent =
            `Hold #${result.hold_id} created successfully`;

        startCountdown(result.expires_at);

        await loadEventSeats();
        await loadEvents();
        updateSelectionSummary();

    } catch (error) {
        alert(error.message);
        await loadEventSeats();

    } finally {
        button.disabled = false;
    }
}

function startCountdown(expiresAt) {
    if (holdTimer) clearInterval(holdTimer);

    const expiry = new Date(expiresAt).getTime();

    function update() {
        const remaining = Math.max(0, expiry - Date.now());
        const seconds = Math.floor(remaining / 1000);

        $("holdCountdown").textContent =
            `Time remaining: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

        if (remaining <= 0) {
            clearInterval(holdTimer);
            activeHold = null;
            $("holdPanel").style.display = "none";
            loadEventSeats();
            loadEvents();
            updateSelectionSummary();
        }
    }

    update();
    holdTimer = setInterval(update, 1000);
}

// --------------------------------------------
// CONFIRM HOLD WITH IDEMPOTENCY KEY
// --------------------------------------------

async function confirmHold() {
    if (!activeHold) return;

    if (!$("paymentModal")) {
        alert("Payment window is missing. Please refresh the page.");
        return;
    }

    $("paymentAmount").textContent = `₹${Number(pendingHoldTotal).toFixed(2)}`;
    $("paymentMessage").textContent = "";
    $("upiId").value = "";
    $("paymentModal").classList.add("show");
}

async function processDemoPayment() {
    if (!activeHold) {
        $("paymentMessage").textContent = "Your seat hold is no longer active.";
        return;
    }

    const upiId = $("upiId").value.trim();
    const upiPattern = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

    if (!upiPattern.test(upiId)) {
        $("paymentMessage").textContent = "Enter a valid demo UPI ID, for example name@okaxis.";
        $("paymentMessage").style.color = "#c62828";
        return;
    }

    const payButton = $("payNowButton");
    const confirmButton = $("confirmHold");
    payButton.disabled = true;
    confirmButton.disabled = true;
    $("paymentMessage").textContent = "Processing demo payment...";
    $("paymentMessage").style.color = "#2057bd";

    const storageKey = `snova_idem_${activeHold.hold_id}`;
    let idempotencyKey = sessionStorage.getItem(storageKey);

    if (!idempotencyKey) {
        idempotencyKey = `SNOVA-${activeHold.hold_id}-${crypto.randomUUID()}`;
        sessionStorage.setItem(storageKey, idempotencyKey);
    }

    try {
        const result = await api(
            `/api/holds/${activeHold.hold_id}/confirm`,
            {
                method: "POST",
                headers: { "Idempotency-Key": idempotencyKey },
                body: JSON.stringify({ upi_id: upiId })
            }
        );

        alert(
            `Demo payment successful!\\nBooking group: ${result.group_id}\\nSeats: ${result.seat_numbers.join(", ")}\\nTotal: ₹${Number(result.total_amount).toFixed(2)}\\nTransaction: ${result.transaction_ref || "-"}`
        );

        sessionStorage.removeItem(storageKey);
        $("paymentModal").classList.remove("show");
        activeHold = null;
        pendingHoldTotal = 0;
        if (holdTimer) clearInterval(holdTimer);
        $("holdPanel").style.display = "none";

        await loadEventSeats();
        await loadEvents();
        await loadMyBookings();
        await loadBookingHistory();
        updateSelectionSummary();

    } catch (error) {
        $("paymentMessage").textContent = error.message;
        $("paymentMessage").style.color = "#c62828";
    } finally {
        payButton.disabled = false;
        confirmButton.disabled = false;
    }
}

async function cancelHold() {
    if (!activeHold) return;

    try {
        await api(`/api/holds/${activeHold.hold_id}/cancel`, {
            method: "POST",
            body: JSON.stringify({})
        });

        activeHold = null;
        if (holdTimer) clearInterval(holdTimer);

        $("holdPanel").style.display = "none";

        await loadEventSeats();
        await loadEvents();
        await loadMyBookings();

        updateSelectionSummary();

    } catch (error) {
        alert(error.message);
    }
}

// --------------------------------------------
// MY BOOKINGS
// --------------------------------------------


async function loadMyBookings() {
    const container = $("myBookingsList");

    if (!token) {
        container.textContent = "Please log in first.";
        return;
    }

    try {
        const data = await api("/api/my-bookings");

        container.innerHTML = "";

        const holds = data.holds || [];
        const bookings = data.bookings || [];

        if (holds.length === 0 && bookings.length === 0) {
            container.textContent = "No holds or bookings yet.";
            return;
        }

        // Status badge styling
        function createStatusBadge(status) {
            const badge = document.createElement("span");

            badge.textContent = status;

            badge.style.cssText =
                "display:inline-block;padding:5px 10px;border-radius:6px;font-size:12px;font-weight:bold;margin-left:8px;";

            if (status === "CONFIRMED" || status === "BOOKED") {
                badge.style.color = "#087f5b";
                badge.style.backgroundColor = "#d1fae5";
            } else if (status === "CANCELLED") {
                badge.style.color = "#dc2626";
                badge.style.backgroundColor = "#fee2e2";
            } else if (status === "EXPIRED") {
                badge.style.color = "#92400e";
                badge.style.backgroundColor = "#fef3c7";
            } else {
                badge.style.color = "#475569";
                badge.style.backgroundColor = "#e2e8f0";
            }

            return badge;
        }

        // Holds section
        const holdHeading = document.createElement("h3");
        holdHeading.textContent = "My Seat Holds";
        holdHeading.style.margin = "15px 0";
        container.appendChild(holdHeading);

        if (holds.length === 0) {
            const empty = document.createElement("p");
            empty.textContent = "No seat holds found.";
            container.appendChild(empty);
        }

        holds.forEach(hold => {
            const item = document.createElement("div");

            item.style.cssText =
                "padding:15px;border-bottom:1px solid #e5eaf2;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;";

            const details = document.createElement("span");

            details.textContent =
                `Hold #${hold.hold_id} — ${hold.event_name} — Expires: ${new Date(hold.expires_at).toLocaleString()}`;

            item.appendChild(details);
            item.appendChild(createStatusBadge(hold.hold_status));

            container.appendChild(item);
        });

        // Bookings section
        const bookingHeading = document.createElement("h3");
        bookingHeading.textContent = "My Confirmed and Cancelled Bookings";
        bookingHeading.style.margin = "25px 0 15px";
        container.appendChild(bookingHeading);

        if (bookings.length === 0) {
            const empty = document.createElement("p");
            empty.textContent = "No bookings found.";
            container.appendChild(empty);
        }

        // Remove duplicate bookings
        const uniqueBookings = [
            ...new Map(
                bookings.map(booking => [
                    booking.booking_id,
                    booking
                ])
            ).values()
        ];

        uniqueBookings.forEach(booking => {
            const item = document.createElement("div");

            item.style.cssText =
                "padding:15px;border-bottom:1px solid #e5eaf2;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;";

            const details = document.createElement("span");

            details.textContent =
                `Booking #${booking.booking_id} — Seat ${booking.seat_number} — ₹${Number(booking.price).toFixed(2)}`;

            item.appendChild(details);
            item.appendChild(createStatusBadge(booking.booking_status));

            container.appendChild(item);
        });

    } catch (error) {
        container.textContent = "Error: " + error.message;
    }
}


// --------------------------------------------
// CANCEL CONFIRMED BOOKING
// --------------------------------------------

async function cancelBooking(bookingId) {
    const confirmCancel = confirm(
        `Are you sure you want to cancel booking #${bookingId}?`
    );

    if (!confirmCancel) return;

    try {
        const result = await api(
            `/api/bookings/${bookingId}/cancel`,
            {
                method: "POST",
                body: JSON.stringify({})
            }
        );

        alert(result.message || "Booking cancelled successfully!");

        await loadBookingHistory();
        await loadMyBookings();
        await loadEventSeats();
        await loadEvents();

    } catch (error) {
        alert("Cancellation failed: " + error.message);
    }
}

// --------------------------------------------
// PASSENGER BOOKING HISTORY
// --------------------------------------------


async function loadBookingHistory() {
    const historyBody = $("bookingHistoryBody");
    const historyMessage = $("historyMessage");

    if (!historyBody || !historyMessage) return;

    if (!token) {
        historyMessage.textContent =
            "Please log in to view booking history.";

        historyBody.innerHTML =
            '<tr><td colspan="9">Please log in first.</td></tr>';

        return;
    }

    try {
        historyMessage.textContent = "Loading booking history...";
        historyBody.innerHTML =
            '<tr><td colspan="9">Please wait...</td></tr>';

        const data = await api("/api/my-bookings");
        const bookings = data.bookings || [];

        // Remove duplicate booking rows using booking ID
        const uniqueBookings = [
            ...new Map(
                bookings.map(booking => [
                    booking.booking_id,
                    booking
                ])
            ).values()
        ];

        historyBody.innerHTML = "";

        if (uniqueBookings.length === 0) {
            historyMessage.textContent = "No bookings found.";

            historyBody.innerHTML =
                '<tr><td colspan="9">You have not booked any seats yet.</td></tr>';

            return;
        }

        uniqueBookings.forEach(booking => {
            const row = document.createElement("tr");

            const values = [
                booking.booking_id,
                currentUser?.name || "-",
                booking.seat_number || "-",
                `₹${Number(booking.price || 0).toFixed(2)}`,
                booking.payment_status || "Not processed",
                booking.booking_status || "-",
                booking.transaction_ref || "-",
                booking.booking_time
                    ? new Date(booking.booking_time).toLocaleString()
                    : "-",
                ""
            ];

            values.forEach((value, index) => {
                const cell = document.createElement("td");

                // Booking status styling
                if (index === 5) {
                    cell.textContent = value || "-";
                    cell.style.fontWeight = "bold";
                    cell.style.padding = "6px 10px";
                    cell.style.borderRadius = "6px";

                    if (value === "CONFIRMED") {
                        cell.style.color = "#087f5b";
                        cell.style.backgroundColor = "#d1fae5";
                    } else if (value === "CANCELLED") {
                        cell.style.color = "#dc2626";
                        cell.style.backgroundColor = "#fee2e2";
                    }
                }

   
             // Cancel booking button
                else if (index === 8 &&
                    booking.booking_status === "CONFIRMED") {

                    const cancelButton =
                        document.createElement("button");

                    cancelButton.textContent = "Cancel Booking";

                    cancelButton.style.cssText =
                        "background:#dc3545;color:white;border:0;padding:7px 10px;border-radius:6px;cursor:pointer";

                    cancelButton.onclick = () =>
                        cancelBooking(booking.booking_id);

                    cell.appendChild(cancelButton);
                }

                else {
                    cell.textContent = value || "-";
                }

                row.appendChild(cell);
            });

            historyBody.appendChild(row);
        });

        historyMessage.textContent =
            `Total bookings: ${uniqueBookings.length}`;

    } catch (error) {
        console.error("Booking history error:", error);

        historyMessage.textContent = error.message;

        historyBody.innerHTML =
            '<tr><td colspan="9">Unable to load booking history.</td></tr>';
    }
}

// --------------------------------------------
// START
// --------------------------------------------

document.addEventListener("DOMContentLoaded", async () => {
    createAccountUI();
    renderAccount();

    $("bookButton").addEventListener("click", bookSeat);

    if ($("payNowButton")) {
        $("payNowButton").addEventListener("click", processDemoPayment);
    }
    if ($("closePaymentModal")) {
        $("closePaymentModal").addEventListener("click", () => {
            $("paymentModal").classList.remove("show");
        });
    }
    if ($("paymentModal")) {
        $("paymentModal").addEventListener("click", event => {
            if (event.target === $("paymentModal")) {
                $("paymentModal").classList.remove("show");
            }
        });
    }

    if (token && currentUser) {
        try {
            await api("/api/me");
            await loadEvents();
            await loadMyBookings();
            await loadBookingHistory();

        } catch (error) {
            console.error("Session error:", error);
            logout();
        }

    } else {
        showLogin();
    }

    // Refresh seat availability periodically.
    setInterval(() => {
        if (token && currentEventId && !activeHold) {
            loadEventSeats();
            loadEvents();
        }
    }, 15000);
});
