require('dotenv').config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const express = require('express');
const cors = require('cors');
const app = express();
const PORT = process.env.PORT || 5000;
const verifyToken = require("./verifyToken");


// Middleware
app.use(
    cors({
        origin: ['http://localhost:5173', 'https://assignment-11-59a34.web.app'],
        credentials: true,
    }),
)
app.use(express.json());

const uri = process.env.MONGO_URI;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    // await client.connect();

    const db = client.db("Assignment-11");
    const roomsCollection = db.collection("rooms");
    const bookingsCollection = db.collection("bookings");
    const reviewsCollection = db.collection("reviews");
    const usersCollection = db.collection("users");

    // Root route
    

    // Top 6 rooms by review
    app.get("/api/top-rooms-by-review", async (req, res) => {
      try {
        const topRooms = await roomsCollection.aggregate([
          {
            $addFields: {
              reviewNumber: { $toDouble: "$review" }
            },
          },
          { $sort: { reviewNumber: -1 } },
          { $limit: 6 },
        ]).toArray();

        res.json(topRooms);
      } catch (error) {
        console.error("Error fetching top rooms:", error);
        res.status(500).json({ error: "Server error" });
      }
    });

    // Get all rooms with optional price filter
    app.get("/api/rooms", async (req, res) => {
      try {
        const { minPrice, maxPrice } = req.query;
        const query = {};

        if (minPrice && maxPrice) {
          query.pricePerNight = {
            $gte: parseFloat(minPrice),
            $lte: parseFloat(maxPrice),
          };
        }

        const rooms = await roomsCollection.find(query).toArray();
        res.json(rooms);
      } catch (error) {
        console.error("Error fetching rooms:", error);
        res.status(500).json({ error: "Server error" });
      }
    });

    // Get available rooms
    app.get("/api/rooms/available", async (req, res) => {
      const { checkIn, checkOut } = req.query;
      if (!checkIn || !checkOut) {
        return res.status(400).json({ error: "Check-in and Check-out required" });
      }

      const start = new Date(checkIn);
      const end = new Date(checkOut);

      try {
        const bookings = await bookingsCollection.find().toArray();

        const bookedRoomIds = bookings
          .filter(b => new Date(b.checkIn) < end && new Date(b.checkOut) > start)
          .map(b => b.roomId);

        const availableRooms = await roomsCollection
          .find({ _id: { $nin: bookedRoomIds.map(id => new ObjectId(id)) } })
          .toArray();

        res.json(availableRooms);
      } catch (error) {
        console.error("Error checking availability:", error);
        res.status(500).json({ error: "Server error" });
      }
    });

    // Get room by ID
    app.get("/api/rooms/:id", async (req, res) => {
      try {
        const room = await roomsCollection.findOne({ _id: new ObjectId(req.params.id) });
        if (!room) return res.status(404).send("Room not found");
        res.json(room);
      } catch (error) {
        res.status(400).send("Invalid ID");
      }
    });

    // Create booking
    app.post("/api/bookings", async (req, res) => {
      const booking = req.body;
      if (!booking.roomId || !booking.email) return res.status(400).send("Missing data");
      booking.createdAt = new Date();
      const result = await bookingsCollection.insertOne(booking);
      res.json(result);
    });

    // Get my bookings (protected)
    app.get("/api/mybookings", verifyToken, async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send("Email required");
      if (req.user.email !== email) return res.status(403).send("Access denied");

      const bookings = await bookingsCollection.find({
        email: { $regex: `^${email}$`, $options: "i" }
      }).toArray();

      res.json(bookings);
    });

    // Delete booking
    app.delete("/api/bookings/:id", async (req, res) => {
      const id = req.params.id;
      const result = await bookingsCollection.deleteOne({ _id: new ObjectId(id) });
      if (result.deletedCount === 0) return res.status(404).send("Booking not found");
      res.json({ success: true });
    });

    // Check if user booked room
    app.get("/api/bookings/check", async (req, res) => {
      const { roomId, email } = req.query;
      const booking = await bookingsCollection.findOne({ roomId, email });
      res.json({ hasBooked: !!booking });
    });

    // Update booking dates
    app.put("/api/bookings/:id", async (req, res) => {
      const id = req.params.id;
      const { checkIn, checkOut } = req.body;

      if (!checkIn || !checkOut) {
        return res.status(400).send("Check-in and Check-out dates required");
      }

      try {
        const result = await bookingsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { checkIn, checkOut } }
        );
        if (result.modifiedCount === 0) {
          return res.status(404).send("Booking not found or already updated");
        }
        res.json({ success: true });
      } catch (error) {
        console.error(error);
        res.status(500).send("Error updating booking");
      }
    });

    // Booked date ranges
    app.get("/api/bookings/dates/:roomId", async (req, res) => {
      const roomId = req.params.roomId;
      try {
        const bookings = await bookingsCollection.find({ roomId }).toArray();

        const bookedRanges = bookings.map(b => ({
          start: new Date(b.checkIn),
          end: new Date(b.checkOut),
        }));

        res.json(bookedRanges);
      } catch (error) {
        console.error("Error fetching booked dates:", error);
        res.status(500).json({ error: "Server error" });
      }
    });

    // Update room availability
    app.put("/api/rooms/:id/availability", async (req, res) => {
      const roomId = req.params.id;
      const { available } = req.body;

      if (typeof available !== "boolean") {
        return res.status(400).json({ error: "Availability must be true or false" });
      }

      try {
        const result = await roomsCollection.updateOne(
          { _id: new ObjectId(roomId) },
          { $set: { available } }
        );

        if (result.modifiedCount === 0) {
          return res.status(404).json({ error: "Room not found or already updated" });
        }

        res.json({ success: true, message: "Room availability updated" });
      } catch (error) {
        console.error("Error updating availability:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    });

    // Get user info (protected)
    app.get("/api/users/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      if (req.user.email !== email) return res.status(403).json({ error: "Access denied" });

      try {
        const user = await usersCollection.findOne({ email });
        if (!user) return res.status(404).json({ error: "User not found" });
        res.json(user);
      } catch (error) {
        res.status(500).json({ error: "Server error" });
      }
    });

    // Update user profile (protected)
    app.put("/api/users/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      if (req.user.email !== email) return res.status(403).json({ error: "Access denied" });

      const updatedInfo = req.body;

      try {
        const result = await usersCollection.updateOne(
          { email },
          { $set: updatedInfo },
          { upsert: true }
        );
        res.json({ success: true, result });
      } catch (error) {
        console.error("Error updating user profile:", error);
        res.status(500).json({ error: "Failed to update profile" });
      }
    });

    // Post review (if booked)
    app.post("/api/reviews", async (req, res) => {
      const { roomId, username, email, rating, comment, timestamp, avatar } = req.body;

      if (!roomId || !email || !rating || !comment) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      const booking = await bookingsCollection.findOne({ roomId, email });
      if (!booking) {
        return res.status(403).json({ error: "Only users who booked this room can leave a review." });
      }

      const existingReview = await reviewsCollection.findOne({ roomId, email });
      if (existingReview) {
        return res.status(409).json({ error: "You have already reviewed this room." });
      }

      await reviewsCollection.insertOne({
        roomId,
        username,
        email,
        rating,
        comment,
        timestamp,
        avatar: avatar || `https://i.pravatar.cc/150?u=${email}`
      });

      res.status(200).json({ success: true });
    });

    // Get all reviews
    app.get("/api/reviews", async (req, res) => {
      try {
        const reviews = await reviewsCollection.find().toArray();
        res.json(reviews);
      } catch (error) {
        console.error("Failed to get all reviews:", error);
        res.status(500).json({ error: "Failed to fetch reviews" });
      }
    });

    // Get reviews for specific room
    app.get("/api/reviews/:roomId", async (req, res) => {
      const roomId = req.params.roomId;

      try {
        const reviews = await reviewsCollection.find({ roomId }).toArray();
        res.json(reviews);
      } catch (error) {
        console.error("Failed to get reviews:", error);
        res.status(500).json({ error: "Failed to fetch reviews" });
      }
    });

  } catch (err) {
    console.error("Server error:", err);
  }
}

run();
app.get("/", (req, res) => res.send("Server running!"));
app.listen(PORT, () => {
  console.log(` Server running on http://localhost:${PORT}`);
});
