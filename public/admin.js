
document.addEventListener("DOMContentLoaded", async () => {
    const token = localStorage.getItem("snova_token");

    if (!token) return;

    async function api(url, options = {}) {
        const response = await fetch(url, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                ...(options.headers || {})
            }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.message || "Request failed");
        }

        return data;
    }

    function safe(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);
    }

    let user;

    try {
        user = await api("/api/me");
    } catch (error) {
        console.error("Account verification failed:", error.message);
        return;
    }

    const profile = document.querySelector(".profile");

    if (profile) {
        profile.innerHTML = `
            <div class="avatar">SR</div>
            <div>
                <strong>${safe(user.name)}</strong>
                <small>${safe(user.role)}</small>
            </div>
        `;
    }

    if (user.role !== "ORGANISER") return;

    const main = document.querySelector(".main-content");
    if (!main) return;

    const panel = document.createElement("section");
    panel.id = "organiserDashboard";
    panel.style.cssText = `
        background:white;
        padding:24px;
        margin:22px 0;
        border-radius:16px;
        box-shadow:0 5px 20px rgba(0,0,0,.05);
    `;

    panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <div>
                <p style="font-size:11px;letter-spacing:2px;color:#2864df;font-weight:bold">
                    ORGANISER CONTROL
                </p>
                <h2 style="margin:5px 0">Event Management</h2>
                <p style="color:#71819c">Create events and manage seat inventory.</p>
            </div>
            <button id="adminRefresh"
                style="padding:11px 16px;background:#edf3ff;color:#2057bd;border:0;border-radius:8px;cursor:pointer">
                Refresh Events
            </button>
        </div>

        <form id="createEventForm"
            style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-top:22px">

            <div>
                <label>Event Name</label>
                <input id="newEventName" required maxlength="150"
                    placeholder="Example: Hyderabad Bus"
                    style="${inputStyle()}">
            </div>

            <div>
                <label>Event Type</label>
                <select id="newEventType" style="${inputStyle()}">
                    <option value="BUS">Bus</option>
                    <option value="CONCERT">Concert</option>
                    <option value="WORKSHOP">Workshop</option>
                    <option value="OTHER">Other</option>
                </select>
            </div>

            <div>
                <label>Seat Capacity</label>
                <input id="newEventCapacity" type="number"
                    min="1" max="5000" required placeholder="40"
                    style="${inputStyle()}">
            </div>

            <div>
                <label>Price per Seat (₹)</label>
                <input id="newEventPrice" type="number"
                    min="0" step="0.01" required placeholder="300"
                    style="${inputStyle()}">
            </div>

            <div style="display:flex;align-items:end">
                <button id="createEventButton" type="submit"
                    style="width:100%;padding:13px;background:#087f5b;color:white;border:0;border-radius:8px;font-weight:bold;cursor:pointer">
                    + Create Event
                </button>
            </div>
        </form>

        <p id="adminMessage" role="status" style="margin-top:14px"></p>

        <hr style="border:0;border-top:1px solid #e8edf5;margin:24px 0">

        <h3>Managed Events</h3>
        <div id="managedEvents" style="margin-top:14px">
            Loading events...
        </div>
    `;

    function inputStyle() {
        return `
            display:block;
            width:100%;
            box-sizing:border-box;
            padding:12px;
            margin-top:7px;
            border:1px solid #d6dfed;
            border-radius:8px;
            background:white;
        `;
    }

    const eventBar = document.getElementById("snovaEventBar");
    if (eventBar) {
        eventBar.insertAdjacentElement("afterend", panel);
    } else {
        const dashboard = document.getElementById("dashboard");
        if (dashboard) dashboard.insertAdjacentElement("beforebegin", panel);
        else main.prepend(panel);
    }

    async function loadManagedEvents() {
        const container = document.getElementById("managedEvents");
        container.textContent = "Loading events...";

        try {
            const events = await api("/api/events");

            if (!events.length) {
                container.textContent = "No events created yet.";
                return;
            }

            container.innerHTML = "";

            events.forEach(event => {
                const card = document.createElement("div");
                card.style.cssText = `
                    display:flex;
                    justify-content:space-between;
                    align-items:center;
                    flex-wrap:wrap;
                    gap:14px;
                    padding:16px;
                    margin:10px 0;
                    border:1px solid #e5eaf2;
                    border-radius:12px;
                `;

                card.innerHTML = `
                    <div>
                        <strong>${safe(event.event_name)}</strong>
                        <p style="margin:6px 0;color:#71819c">
                            ${safe(event.event_type)} ·
                            Capacity: ${Number(event.capacity)} ·
                            Available: ${Number(event.available_seats)}
                        </p>
                    </div>
                    <button type="button"
                        data-event-id="${Number(event.event_id)}"
                        class="reconcileButton"
                        style="padding:10px 14px;background:#edf3ff;color:#2057bd;border:0;border-radius:8px;cursor:pointer">
                        Reconcile Inventory
                    </button>
                `;

                container.appendChild(card);
            });

            container.querySelectorAll(".reconcileButton").forEach(button => {
                button.addEventListener("click", async () => {
                    button.disabled = true;
                    button.textContent = "Checking...";

                    try {
                        const result = await api(
                            `/api/events/${button.dataset.eventId}/reconcile`,
                            { method: "POST", body: "{}" }
                        );

                        alert(
                            `Inventory check complete\n\nCapacity: ${result.capacity}\nAvailable: ${result.available}\nActive holds: ${result.active_holds}\nConfirmed bookings: ${result.confirmed_bookings}\nConsistent: ${result.consistent ? "YES" : "NO"}`
                        );

                        await loadManagedEvents();
                    } catch (error) {
                        alert(error.message);
                        button.disabled = false;
                        button.textContent = "Reconcile Inventory";
                    }
                });
            });
        } catch (error) {
            container.textContent = error.message;
        }
    }

    document.getElementById("createEventForm").addEventListener(
        "submit",
        async event => {
            event.preventDefault();

            const button = document.getElementById("createEventButton");
            const message = document.getElementById("adminMessage");

            button.disabled = true;
            button.textContent = "Creating...";
            message.textContent = "";

            const payload = {
                event_name: document.getElementById("newEventName").value.trim(),
                event_type: document.getElementById("newEventType").value,
                capacity: Number(document.getElementById("newEventCapacity").value),
                seat_price: Number(document.getElementById("newEventPrice").value)
            };

            try {
                const result = await api("/api/events", {
                    method: "POST",
                    body: JSON.stringify(payload)
                });

                message.style.color = "#087f5b";
                message.textContent =
                    `Event created successfully! ${result.capacity} seats allocated.`;

                event.target.reset();

                await loadManagedEvents();

                // Refresh the passenger event selector if present.
                const refresh = document.getElementById("refreshEvents");
                if (refresh) refresh.click();
            } catch (error) {
                message.style.color = "#c62828";
                message.textContent = error.message;
            } finally {
                button.disabled = false;
                button.textContent = "+ Create Event";
            }
        }
    );

    document.getElementById("adminRefresh").addEventListener(
        "click",
        loadManagedEvents
    );

    await loadManagedEvents();
});
