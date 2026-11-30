
const API = "";

// =====================================
// APPLICATION DATA
// =====================================

let seats = [];
let selectedSeats = [];
let passengerId = localStorage.getItem("snova_user_id");
let passengerName = localStorage.getItem("snova_user_name") || "Passenger";
let pendingBooking = null;

// =====================================
// LOAD SEATS FROM MYSQL
// =====================================

async function loadSeats() {
    const seatGrid = document.getElementById("seatGrid");

    try {
        seatGrid.innerHTML = "<p>Loading bus seats...</p>";

        const response = await fetch(`${API}/api/seats`);

        if (!response.ok) {
            throw new Error("Unable to fetch seats");
        }

        seats = await response.json();

        // Remove selections that are no longer available
        selectedSeats = selectedSeats.filter(selected =>
            seats.some(seat =>
                Number(seat.seat_id) === Number(selected.seat_id) &&
                String(seat.status).toUpperCase() === "AVAILABLE"
            )
        );

        displaySeats();
        updateDashboard();

    } catch (error) {
        console.error(error);
        seatGrid.innerHTML =
            "<p>Unable to load seats. Check your server.</p>";
    }
}

// =====================================
// DISPLAY BUS SEATS
// =====================================

function displaySeats() {
    const seatGrid = document.getElementById("seatGrid");

    seatGrid.innerHTML = "";

    for (let row = 1; row <= 10; row++) {
        const busRow = document.createElement("div");
        busRow.className = "bus-row";

        const leftPair = document.createElement("div");
        leftPair.className = "seat-pair";

        const rightPair = document.createElement("div");
        rightPair.className = "seat-pair";

        ["A", "B", "C", "D"].forEach(letter => {
            const seatNumber = `${row}${letter}`;

            const seat = seats.find(
                item => item.seat_number === seatNumber
            );

            if (!seat) return;

            const button = document.createElement("button");
            const status = String(seat.status).toLowerCase();

            const isSelected = selectedSeats.some(
                item => Number(item.seat_id) === Number(seat.seat_id)
            );

            button.className = `seat ${status}`;

            if (isSelected && status === "available") {
                button.classList.add("selected");
            }

            button.disabled =
                status !== "available" || Boolean(pendingBooking);

            button.innerHTML = `
                <strong>${seat.seat_number}</strong>
                <small>${seat.seat_type}</small>
                <span>₹${Number(seat.price).toFixed(0)}</span>
            `;

            button.addEventListener("click", () => {
                selectSeat(seat);
            });

            if (letter === "A" || letter === "B") {
                leftPair.appendChild(button);
            } else {
                rightPair.appendChild(button);
            }
        });

        busRow.appendChild(leftPair);
        busRow.appendChild(rightPair);

        seatGrid.appendChild(busRow);
    }
}

// =====================================
// SELECT OR DESELECT MULTIPLE SEATS
// =====================================

function selectSeat(seat) {
    if (String(seat.status).toUpperCase() !== "AVAILABLE") {
        return;
    }

    if (pendingBooking) {
        alert("Please complete or cancel your current booking first.");
        return;
    }

    const existingIndex = selectedSeats.findIndex(
        item => Number(item.seat_id) === Number(seat.seat_id)
    );

    if (existingIndex >= 0) {
        selectedSeats.splice(existingIndex, 1);
    } else {
        selectedSeats.push(seat);
    }

    updateSelectionSummary();
    displaySeats();
    updateDashboard();
}

// =====================================
// UPDATE BOOKING SUMMARY
// =====================================

function updateSelectionSummary() {
    const count = selectedSeats.length;

    const total = selectedSeats.reduce(
        (sum, seat) => sum + Number(seat.price),
        0
    );

    const firstSeat = selectedSeats[0];

    document.getElementById("selectedSeatName").textContent =
        count > 0
            ? selectedSeats.map(s => s.seat_number).join(", ")
            : "None";

    document.getElementById("selectedSeatType").textContent =
        count > 0
            ? `${count} seat(s) selected`
            : "Choose seats to continue";

    document.getElementById("seatPrice").textContent =
        firstSeat
            ? `₹${Number(firstSeat.price).toFixed(2)}`
            : "₹0.00";

    document.getElementById("totalPrice").textContent =
        `₹${total.toFixed(2)}`;

    document.getElementById("bookButton").disabled =
        count === 0 || Boolean(pendingBooking);

    document.getElementById("bookButton").textContent =
        count > 1
            ? `Continue with ${count} Seats →`
            : "Continue to Booking →";
}

// =====================================
// DASHBOARD STATISTICS
// =====================================

function updateDashboard() {
    const total = seats.length;

    const available = seats.filter(
        seat => String(seat.status).toUpperCase() === "AVAILABLE"
    ).length;

    const booked = seats.filter(
        seat => String(seat.status).toUpperCase() === "BOOKED"
    ).length;

    document.getElementById("totalSeats").textContent = total;
    document.getElementById("availableSeats").textContent = available;
    document.getElementById("bookedSeats").textContent = booked;

    document.getElementById("selectedSeats").textContent =
        selectedSeats.length;
}

// =====================================
// PASSENGER ACCOUNT REGISTRATION
// =====================================

async function registerPassenger() {
    const name = prompt("Enter account holder name:");

    if (!name || !name.trim()) return null;

    const email = prompt("Enter account holder email:");

    if (!email || !email.trim()) return null;

    const password = prompt("Create a password:");

    if (!password) return null;

    const response = await fetch(`${API}/api/register`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: name.trim(),
            email: email.trim(),
            password
        })
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.message || "Registration failed");
    }

    passengerId = result.user_id;
    passengerName = name.trim();

    localStorage.setItem("snova_user_id", passengerId);
    localStorage.setItem("snova_user_name", passengerName);

    return passengerId;
}

// =====================================
// CREATE PASSENGER DETAILS MODAL
// =====================================

function createPassengerModal() {
    let modal = document.getElementById("passengerDetailsModal");

    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "passengerDetailsModal";

    modal.style.cssText = `
        display:none;
        position:fixed;
        inset:0;
        background:rgba(0,0,0,0.65);
        z-index:10000;
        align-items:center;
        justify-content:center;
        padding:15px;
    `;

    modal.innerHTML = `
        <div style="
            background:white;
            width:100%;
            max-width:650px;
            max-height:90vh;
            overflow-y:auto;
            border-radius:16px;
            padding:25px;
            color:#17233c;
        ">

            <h2 style="margin-top:0;">
                Passenger Details
            </h2>

            <p style="color:#64748b;">
                Enter the details of each passenger travelling.
            </p>

            <div id="passengerForms"></div>

            <div style="
                display:flex;
                gap:10px;
                justify-content:flex-end;
                margin-top:20px;
                flex-wrap:wrap;
            ">
                <button type="button" id="cancelPassengerForm"
                    style="
                        padding:12px 20px;
                        border:1px solid #ccc;
                        border-radius:8px;
                        background:white;
                        cursor:pointer;
                    ">
                    Cancel
                </button>

                <button type="button" id="submitPassengerForm"
                    style="
                        padding:12px 22px;
                        border:0;
                        border-radius:8px;
                        background:#2864df;
                        color:white;
                        font-weight:bold;
                        cursor:pointer;
                    ">
                    Confirm Passengers →
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    document.getElementById("cancelPassengerForm")
        .addEventListener("click", () => {
            modal.style.display = "none";
        });

    document.getElementById("submitPassengerForm")
        .addEventListener("click", submitPassengerDetails);

    return modal;
}

// =====================================
// SHOW PASSENGER DETAILS FOR EACH SEAT
// =====================================

function openPassengerDetails() {
    const modal = createPassengerModal();
    const container = document.getElementById("passengerForms");

    container.innerHTML = "";

    selectedSeats.forEach((seat, index) => {
        const card = document.createElement("div");

        card.style.cssText = `
            border:1px solid #dbe3f0;
            padding:16px;
            margin-bottom:15px;
            border-radius:12px;
            background:#f8faff;
        `;

        card.innerHTML = `
            <h3 style="margin-top:0;color:#2864df;">
                Passenger ${index + 1} – Seat ${seat.seat_number}
            </h3>

            <label>Passenger Name</label>
            <input
                type="text"
                class="passenger-name"
                maxlength="100"
                placeholder="Enter passenger name"
                required
                style="${passengerInputStyle()}"
            >

            <label>Age</label>
            <input
                type="number"
                class="passenger-age"
                min="1"
                max="120"
                placeholder="Enter age"
                required
                style="${passengerInputStyle()}"
            >

            <label>Gender</label>
            <select
                class="passenger-gender"
                required
                style="${passengerInputStyle()}"
            >
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
            </select>
        `;

        container.appendChild(card);
    });

    modal.style.display = "flex";
}

function passengerInputStyle() {
    return `
        display:block;
        width:100%;
        box-sizing:border-box;
        padding:11px;
        margin:7px 0 15px;
        border:1px solid #cbd5e1;
        border-radius:8px;
        font-size:14px;
        background:white;
    `;
}

// =====================================
// SUBMIT PASSENGER DETAILS AND BOOK
// =====================================

async function submitPassengerDetails() {
    const names = document.querySelectorAll(".passenger-name");
    const ages = document.querySelectorAll(".passenger-age");
    const genders = document.querySelectorAll(".passenger-gender");

    const passengers = [];

    for (let i = 0; i < selectedSeats.length; i++) {
        const name = names[i].value.trim();
        const age = Number(ages[i].value);
        const gender = genders[i].value;

        if (!name || !Number.isInteger(age) || age < 1 ||
            age > 120 || !gender) {
            alert(`Please complete all details for Passenger ${i + 1}.`);
            return;
        }

        passengers.push({
            seat_id: Number(selectedSeats[i].seat_id),
            passenger_name: name,
            age,
            gender
        });
    }

    const button = document.getElementById("submitPassengerForm");
    button.disabled = true;
    button.textContent = "Creating Booking...";

    try {
        const response = await fetch(`${API}/api/book`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                user_id: Number(passengerId),
                passengers
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Booking failed");
        }

        pendingBooking = result;

        document.getElementById("passengerDetailsModal").style.display =
            "none";

        updateSelectionSummary();

        await loadSeats();

        openPaymentModal();

        await loadBookingHistory();

    } catch (error) {
        console.error("Booking error:", error);
        alert(error.message);

    } finally {
        button.disabled = false;
        button.textContent = "Confirm Passengers →";
    }
}

// =====================================
// BOOK SEATS
// =====================================

async function bookSeat() {
    if (selectedSeats.length === 0 || pendingBooking) {
        alert("Please select at least one seat.");
        return;
    }

    const button = document.getElementById("bookButton");

    try {
        button.disabled = true;
        button.textContent = "Please wait...";

        if (!passengerId) {
            const id = await registerPassenger();

            if (!id) return;
        }

        openPassengerDetails();

    } catch (error) {
        console.error(error);
        alert(error.message);

    } finally {
        if (!pendingBooking) {
            button.disabled = selectedSeats.length === 0;
            button.textContent = "Continue to Booking →";
        }
    }
}

// =====================================
// OPEN UPI PAYMENT WINDOW
// =====================================

function openPaymentModal() {
    if (!pendingBooking) return;

    document.getElementById("paymentAmount").textContent =
        `₹${Number(pendingBooking.total_amount).toFixed(2)}`;

    document.getElementById("upiId").value = "";
    document.getElementById("paymentMessage").textContent = "";

    document.getElementById("paymentModal").classList.add("show");
}

// =====================================
// UPI PAYMENT
// =====================================

async function makePayment() {
    if (!pendingBooking) {
        alert("No pending booking found.");
        return;
    }

    const upiId = document.getElementById("upiId").value.trim();
    const message = document.getElementById("paymentMessage");
    const button = document.getElementById("payNowButton");

    const upiPattern = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/;

    if (!upiPattern.test(upiId)) {
        message.style.color = "red";
        message.textContent = "Please enter a valid UPI ID.";
        return;
    }

    try {
        button.disabled = true;
        button.textContent = "Processing Payment...";

        message.style.color = "#2864df";
        message.textContent = "Processing your demo payment...";

        const response = await fetch(`${API}/api/payment`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                group_id: pendingBooking.group_id,
                user_id: pendingBooking.user_id,
                upi_id: upiId
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Payment failed");
        }

        if (result.payment_status !== "SUCCESS") {
            throw new Error("Payment was not confirmed.");
        }

        showBookingTicket(result, upiId);

        pendingBooking = null;
        selectedSeats = [];

        updateSelectionSummary();

        await loadSeats();
        await loadBookingHistory();

    } catch (error) {
        message.style.color = "red";
        message.textContent = error.message;

        console.error("Payment error:", error);

    } finally {
        button.disabled = false;
        button.textContent = "Pay Now →";
    }
}

// =====================================
// DISPLAY GROUP TICKET
// =====================================

function showBookingTicket(payment, upiId) {
    const bookings = payment.bookings || [];

    const passengerNames = bookings.map(
        b => `${b.passenger_name} (${b.age}, ${b.gender})`
    );

    const seatNumbers = bookings.map(
        b => b.seat_number
    );

    const seatTypes = bookings.map(
        b => b.seat_type
    );

    document.getElementById("ticketBookingId").textContent =
        payment.group_id || payment.booking_id || "-";

    document.getElementById("ticketPassenger").textContent =
        passengerNames.join(", ");

    document.getElementById("ticketSeat").textContent =
        seatNumbers.join(", ");

    document.getElementById("ticketSeatType").textContent =
        seatTypes.join(", ");

    document.getElementById("ticketAmount").textContent =
        `₹${Number(payment.amount).toFixed(2)}`;

    document.getElementById("ticketTransactionId").textContent =
        payment.transaction_id || "-";

    document.getElementById("ticketUpiId").textContent =
        payment.upi_id || upiId;

    document.getElementById("paymentModal").classList.remove("show");
    document.getElementById("ticketModal").classList.add("show");
}

// =====================================
// VIEW TICKET FROM BOOKING HISTORY
// =====================================

function viewHistoryTicket(booking) {
    if (booking.payment_status !== "SUCCESS") {
        alert("Ticket is available only for paid bookings.");
        return;
    }

    if (booking.booking_status === "CANCELLED") {
        alert("This booking has been cancelled.");
        return;
    }

    document.getElementById("ticketBookingId").textContent =
        booking.group_id || booking.booking_id;

    document.getElementById("ticketPassenger").textContent =
        booking.passenger_name || "-";

    document.getElementById("ticketSeat").textContent =
        booking.seat_number || "-";

    document.getElementById("ticketSeatType").textContent =
        booking.seat_type || "-";

    document.getElementById("ticketAmount").textContent =
        `₹${Number(booking.amount).toFixed(2)}`;

    document.getElementById("ticketTransactionId").textContent =
        booking.transaction_ref || "-";

    document.getElementById("ticketUpiId").textContent =
        booking.upi_id || "-";

    document.getElementById("ticketModal").classList.add("show");
}

// =====================================
// PRINT TICKET
// =====================================

function printTicket() {
    window.print();
}

// =====================================
// CLOSE TICKET
// =====================================

function closeTicket() {
    document.getElementById("ticketModal").classList.remove("show");
}

// =====================================
// CANCEL UNPAID GROUP BOOKING
// =====================================

async function cancelBooking(booking) {
    if (booking.payment_status === "SUCCESS") {
        alert("Paid bookings cannot be cancelled.");
        return;
    }

    if (booking.booking_status !== "PAYMENT PENDING") {
        alert("This booking cannot be cancelled.");
        return;
    }

    if (!booking.group_id) {
        alert("This is an older single booking. Please contact the administrator to cancel it.");
        return;
    }

    const confirmed = confirm(
        `Cancel the entire booking group containing seat ${booking.seat_number}? All seats in this unpaid group will be released.`
    );

    if (!confirmed) return;

    try {
        const response = await fetch(
            `${API}/api/groups/${booking.group_id}/cancel`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    user_id: Number(passengerId)
                })
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Cancellation failed");
        }

        alert(result.message);

        selectedSeats = [];
        updateSelectionSummary();

        await loadSeats();
        await loadBookingHistory();

    } catch (error) {
        console.error("Cancellation error:", error);
        alert(error.message);
    }
}

// =====================================
// LOAD BOOKING HISTORY
// =====================================

async function loadBookingHistory() {
    const historyBody =
        document.getElementById("bookingHistoryBody");

    const historyMessage =
        document.getElementById("historyMessage");

    const userId = localStorage.getItem("snova_user_id");

    if (!userId) {
        historyMessage.textContent =
            "Please register to view booking history.";

        historyBody.innerHTML = `
            <tr>
                <td colspan="9">No passenger account found.</td>
            </tr>
        `;

        return;
    }

    try {
        historyMessage.textContent = "Loading booking history...";

        historyBody.innerHTML = `
            <tr>
                <td colspan="9">Please wait...</td>
            </tr>
        `;

        const response = await fetch(
            `${API}/api/bookings/history/${encodeURIComponent(userId)}`
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.message || "Unable to load booking history."
            );
        }

        const bookings = result.bookings || [];

        if (bookings.length === 0) {
            historyMessage.textContent = "No bookings found.";

            historyBody.innerHTML = `
                <tr>
                    <td colspan="9">You have not booked any seats yet.</td>
                </tr>
            `;

            return;
        }

        historyMessage.textContent =
            `Total bookings: ${result.total_bookings}`;

        historyBody.innerHTML = "";

        bookings.forEach(booking => {
            const row = document.createElement("tr");

            const status = String(
                booking.booking_status || "PAYMENT PENDING"
            );

            let statusClass = "pending";

            if (status === "CONFIRMED") {
                statusClass = "confirmed";
            } else if (status === "CANCELLED") {
                statusClass = "cancelled";
            }

            const paymentDate = booking.payment_time
                ? new Date(booking.payment_time).toLocaleString("en-IN")
                : "-";

            const values = [
                booking.booking_id,
                booking.passenger_name,
                booking.seat_number,
                `₹${Number(booking.amount).toFixed(2)}`,
                booking.payment_status || "PENDING"
            ];

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value ?? "-";
                row.appendChild(cell);
            });

            // BOOKING STATUS

            const statusCell = document.createElement("td");
            const badge = document.createElement("span");

            badge.className = `history-status ${statusClass}`;
            badge.textContent = status;

            statusCell.appendChild(badge);
            row.appendChild(statusCell);

            // TRANSACTION ID

            const transactionCell = document.createElement("td");
            transactionCell.textContent =
                booking.transaction_ref || "-";

            row.appendChild(transactionCell);

            // PAYMENT DATE

            const dateCell = document.createElement("td");
            dateCell.textContent = paymentDate;

            row.appendChild(dateCell);

            // ACTION BUTTONS

            const actionCell = document.createElement("td");

            if (
                status === "CONFIRMED" &&
                booking.payment_status === "SUCCESS"
            ) {
                const viewButton = document.createElement("button");

                viewButton.type = "button";
                viewButton.className =
                    "history-action-button view-ticket-button";

                viewButton.textContent = "View Ticket";

                viewButton.addEventListener("click", () => {
                    viewHistoryTicket(booking);
                });

                actionCell.appendChild(viewButton);
            }

            if (
                status === "PAYMENT PENDING" &&
                booking.payment_status !== "SUCCESS"
            ) {
                const cancelButton = document.createElement("button");

                cancelButton.type = "button";
                cancelButton.className =
                    "history-action-button cancel-booking-button";

                cancelButton.textContent = "Cancel Booking";

                cancelButton.addEventListener("click", async () => {
                    cancelButton.disabled = true;
                    cancelButton.textContent = "Cancelling...";

                    await cancelBooking(booking);
                });

                actionCell.appendChild(cancelButton);
            }

            if (status === "CANCELLED") {
                actionCell.textContent = "No actions available";
            }

            row.appendChild(actionCell);
            historyBody.appendChild(row);
        });

    } catch (error) {
        console.error("Booking history error:", error);

        historyMessage.textContent =
            "Unable to load booking history.";

        historyBody.innerHTML = `
            <tr>
                <td colspan="9">${error.message}</td>
            </tr>
        `;
    }
}

// =====================================
// EVENT LISTENERS
// =====================================

document.getElementById("bookButton").addEventListener(
    "click",
    bookSeat
);

document.getElementById("payNowButton").addEventListener(
    "click",
    makePayment
);

document.getElementById("printTicketButton").addEventListener(
    "click",
    printTicket
);

document.getElementById("closeTicketButton").addEventListener(
    "click",
    closeTicket
);

document.getElementById("refreshHistoryButton").addEventListener(
    "click",
    loadBookingHistory
);

// Don't close payment while a booking is awaiting payment.

document.getElementById("closePaymentModal").addEventListener(
    "click",
    () => {
        alert(
            "Please complete the payment or cancel the unpaid booking from Booking History."
        );
    }
);

// =====================================
// START APPLICATION
// =====================================

document.addEventListener("DOMContentLoaded", () => {
    loadSeats();
    loadBookingHistory();
});
