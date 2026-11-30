SNOVA RIDE – Bus Seat Booking Management System

About the Project:

SNOVA RIDE is a web-based bus seat booking application. It helps users select bus seats, enter passenger details, make demo payments and manage their bookings easily.
The system allows users to book seats for multiple passengers in a single booking.

 Main Features:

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
- Automatically release cancelled seats.

 Technologies Used:

- HTML – Webpage design
- CSS – Website styling
- JavaScript – Website functionality
- Node.js – Backend development
- Express.js – Server management
- MySQL – Database management

 Database Details:

Database Name: `seat_booking_db`

Tables:
- Users
- Seats
- Bookings
- Booking Passengers
- Booking Groups
- Payments

 How to Run the Project

1. Download or clone the project from GitHub.
2. Open the project in VS Code.
3. Install the required packages:
   ```bash
   npm install
   ```
4. Create a `.env` file in the project root directory using the sample configuration from `.env.example`.
5. Add your MySQL connection details:
```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=seat_booking_db
PORT=5000
```
Note:
- `.env.example` contains sample database configuration.
- Create your own `.env` file using the same variables.
- Replace `your_mysql_password` with your actual MySQL password.
- Never upload your actual `.env` file or database credentials to GitHub.
- Make sure MySQL is running before starting the application.

6. Create the `seat_booking_db` database and required tables.
7. Start the application:
   ```bash
   node server.js
   ```
8. Open your browser and visit:

   `http://localhost:5000`

 Payment Information:

This project uses a demo UPI payment system. No real money is transferred.

 Project Testing:

The following features have been tested:
- Multiple passenger booking
- Passenger details storage
- Combined payment
- Ticket confirmation
- Booking history
- Booking cancellation
- Automatic seat release

Developer:

GitHub : [Firdose19](https://github.com/Firdose19)

Project Name : SNOVA RIDE

Project Type : Full-Stack Web Application


 Project Screenshots:

 1. Dashboard
![SNOVA RIDE Dashboard](dashbord.png)

 2. Bus Seat Booking
![Bus Seat Booking](seat-booking.png)

 3. Booking History
![Booking History](booking-history.png) 
