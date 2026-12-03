# SNOVA RIDE – Bus Seat Booking Management System

## About the Project

SNOVA RIDE is a full-stack web-based bus seat booking application. It allows users to view available seats, select multiple seats, enter passenger details, make demo UPI payments and manage their bookings.

The system is designed to provide a simple and reliable bus seat booking experience with secure booking management.

## Live Application

[Open SNOVA RIDE](https://snova-ride-bus-seat-booking.onrender.com)

## Main Features

- View 40 bus seats.
- Check available and booked seats.
- Select multiple seats.
- Enter passenger name, age and gender.
- Calculate ticket prices automatically.
- Make demo UPI payments.
- Generate booking confirmation tickets.
- Print tickets.
- View booking history.
- Cancel eligible unpaid bookings.
- Automatically release cancelled or expired seats.
- Organiser login and management permissions.

## Technical Requirements (G1–G5)

| Requirement | Implementation |
|---|---|
| G1 – Prevent Double Booking | Database transactions and row locking |
| G2 – Temporary Seat Holds | Two-minute seat holds with automatic expiry |
| G3 – Idempotent Confirmation | Prevent duplicate booking confirmation |
| G4 – Authentication | Login, authentication and organiser permissions |
| G5 – Inventory Reconciliation | Verify and reconcile seat inventory |

## Technologies Used

- HTML – Webpage structure
- CSS – Website styling
- JavaScript – Frontend functionality
- Node.js – Backend runtime
- Express.js – Backend framework
- MySQL – Database management

## Database Details

**Database Name:** `seat_booking_db`

**Database Tables:**

1. users
2. seats
3. bookings
4. booking_passengers
5. booking_groups
6. payments
7. events
8. event_seats
9. seat_holds
10. seat_hold_items
11. booking_idempotency

## How to Run the Project Locally

### 1. Clone the repository

```bash
git clone https://github.com/Firdose19/SNOVA-RIDE-Bus-Seat-Booking.git
```

### 2. Open the project

Open the downloaded project folder in VS Code.

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file in the project root using `.env.example` as a reference.

Example configuration:

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=seat_booking_db
PORT=5000
JWT_SECRET=your_private_secret_key
```

Replace the sample values with your own local database credentials and a private JWT secret of at least 32 characters.

**Security:** Never upload your actual `.env` file, database password or JWT secret to GitHub.

### 5. Set up the database

Start MySQL and create the `seat_booking_db` database.

Import the provided `database.sql` file to create the required tables.

### 6. Start the application

```bash
node server.js
```

### 7. Open the application

Visit:

```text
http://localhost:5000
```

## Payment Information

This project uses a demo UPI payment system for demonstration purposes. No real money is transferred.

## Project Testing

The following functionality has been tested:

- Multiple passenger booking
- Passenger details storage
- Combined payment
- Ticket confirmation
- Booking history
- Booking cancellation
- Automatic seat release
- Temporary seat holds
- Authentication and organiser permissions
- Inventory reconciliation

## Project Screenshots

### 1. Dashboard

![SNOVA RIDE Dashboard](dashbord.png)

### 2. Bus Seat Booking

![Bus Seat Booking](seat-booking.png)

### 3. Booking History

![Booking History](booking-history.png)

## Deployment

- **Hosting:** Render
- **Database:** TiDB Cloud
- **Source Code:** GitHub

## Developer

**GitHub:** [Firdose19](https://github.com/Firdose19)

**Project Name:** SNOVA RIDE

**Project Type:** Full-Stack Web Application
