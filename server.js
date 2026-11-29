const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;

// ─── JSON File Database ─────────────────────────────────────────
const DB_FILE = path.join(__dirname, 'data.json');
const IMAGES_DIR = path.join(__dirname, 'public', 'images');

if (!fs.existsSync(IMAGES_DIR)) {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}

const DEFAULT_SETTINGS = {
  company_name: 'Newwalia Travels',
  tagline: 'Premium Volvo Bus Service from Dharamshala',
  phone: '+91-XXXXXXXXXX',
  email: 'info@newwaliatravels.com',
  address: 'Dharamshala, Himachal Pradesh, India',
  whatsapp: '+91-XXXXXXXXXX',
  desktop_bg: '/images/hero-desktop.webp',
  mobile_bg: '/images/hero-mobile.jpg'
};

function getDefaultDB() {
  return {
    admin: {
      username: 'newwaliatravels.com',
      password: bcrypt.hashSync('newwalia1920@1', 10)
    },
    routes: [],
    bookings: [],
    contacts: [],
    settings: { ...DEFAULT_SETTINGS },
    nextRouteId: 1,
    nextBookingId: 1,
    nextContactId: 1
  };
}

function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      parsed.routes = Array.isArray(parsed.routes) ? parsed.routes : [];
      parsed.bookings = Array.isArray(parsed.bookings) ? parsed.bookings : [];
      parsed.contacts = Array.isArray(parsed.contacts) ? parsed.contacts : [];
      parsed.settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
      return parsed;
    }
  } catch (err) {
    console.error('Error loading database:', err.message);
  }
  return getDefaultDB();
}

function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// Initialize DB on startup (without adding any routes)
let db = loadDB();
saveDB(db);

// ─── Middleware ──────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'newwalia-travels-secret-key-2026',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// Image upload config (supports desktop & mobile hero backgrounds)
const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, IMAGES_DIR),
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(rawExt) ? rawExt : '.jpg';
    const target = req.body && req.body.target === 'mobile' ? 'mobile' : 'desktop';
    cb(null, `custom-${target}-${Date.now()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (allowedMimeTypes.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, WebP, or GIF images are allowed'));
    }
  }
});

function requireAuth(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}

// ─── Public API Routes ──────────────────────────────────────────

app.get('/api/routes', (req, res) => {
  db = loadDB();
  const active = db.routes.filter(r => r.status === 'active');
  active.sort((a, b) => String(a.departure_time).localeCompare(String(b.departure_time)));
  res.json(active);
});

app.get('/api/settings', (req, res) => {
  db = loadDB();
  res.json(db.settings);
});

app.post('/api/bookings', (req, res) => {
  db = loadDB();
  const routeId = Number(req.body.route_id);
  const passenger_name = String(req.body.passenger_name || '').trim();
  const phone = String(req.body.phone || '').trim();
  const email = String(req.body.email || '').trim();
  const seatCount = parseInt(req.body.seats, 10) || 1;

  if (!Number.isInteger(routeId) || !passenger_name || !phone) {
    return res.status(400).json({ error: 'Passenger name, phone number, and valid route are required.' });
  }
  if (seatCount < 1 || seatCount > 10) {
    return res.status(400).json({ error: 'Seats per booking must be between 1 and 10.' });
  }

  const route = db.routes.find(r => r.id === routeId && r.status === 'active');
  if (!route) {
    return res.status(404).json({ error: 'Selected route is unavailable or not found.' });
  }
  if (route.seats_available < seatCount) {
    return res.status(400).json({ error: `Only ${route.seats_available} seat(s) left on this route.` });
  }

  const booking = {
    id: db.nextBookingId++,
    route_id: routeId,
    passenger_name,
    phone,
    email: email || null,
    seats: seatCount,
    booking_date: new Date().toISOString(),
    status: 'pending'
  };
  db.bookings.push(booking);
  route.seats_available -= seatCount;
  saveDB(db);
  res.json({ success: true, booking_id: booking.id });
});

app.post('/api/contact', (req, res) => {
  db = loadDB();
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim();
  const phone = String(req.body.phone || '').trim();
  const message = String(req.body.message || '').trim();

  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Name, email, and message are required.' });
  }

  const contact = {
    id: db.nextContactId++,
    name,
    email,
    phone: phone || null,
    message,
    created_at: new Date().toISOString(),
    is_read: false
  };
  db.contacts.push(contact);
  saveDB(db);
  res.json({ success: true });
});

// ─── Auth Routes ────────────────────────────────────────────────

app.post('/api/admin/login', (req, res) => {
  db = loadDB();
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (username !== db.admin.username || !bcrypt.compareSync(password, db.admin.password)) {
    return res.status(401).json({ error: 'Invalid login ID or password.' });
  }
  req.session.isAdmin = true;
  res.json({ success: true, username: db.admin.username });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

app.get('/api/admin/check', (req, res) => {
  res.json({ isAdmin: !!(req.session && req.session.isAdmin) });
});

// ─── Admin API Routes ───────────────────────────────────────────

app.get('/api/admin/routes', requireAuth, (req, res) => {
  db = loadDB();
  const sorted = [...db.routes].sort((a, b) => b.id - a.id);
  res.json(sorted);
});

app.post('/api/admin/routes', requireAuth, (req, res) => {
  db = loadDB();
  const route_name = String(req.body.route_name || '').trim();
  const origin = String(req.body.origin || '').trim();
  const destination = String(req.body.destination || '').trim();
  const departure_time = String(req.body.departure_time || '').trim();
  const arrival_time = String(req.body.arrival_time || '').trim();
  const bus_type = String(req.body.bus_type || 'Volvo AC Semi-Sleeper').trim();
  const boarding_point = String(req.body.boarding_point || '').trim();
  const frequency = String(req.body.frequency || 'Daily').trim();
  const fare = parseFloat(req.body.fare);
  const parsedSeats = parseInt(req.body.seats_available, 10);
  const seats_available = Number.isFinite(parsedSeats) && parsedSeats >= 0 ? parsedSeats : 40;
  const status = req.body.status === 'inactive' ? 'inactive' : 'active';

  if (!route_name || !origin || !destination || !departure_time || !arrival_time || !Number.isFinite(fare) || fare < 0) {
    return res.status(400).json({ error: 'Please complete all required route fields with a valid fare.' });
  }

  const route = {
    id: db.nextRouteId++,
    route_name,
    origin,
    destination,
    departure_time,
    arrival_time,
    bus_type,
    boarding_point,
    frequency,
    fare,
    seats_available,
    status,
    created_at: new Date().toISOString()
  };
  db.routes.push(route);
  saveDB(db);
  res.json({ success: true, id: route.id, route });
});

app.put('/api/admin/routes/:id', requireAuth, (req, res) => {
  db = loadDB();
  const id = parseInt(req.params.id, 10);
  const route = db.routes.find(r => r.id === id);
  if (!route) return res.status(404).json({ error: 'Route not found' });

  const route_name = String(req.body.route_name || '').trim();
  const origin = String(req.body.origin || '').trim();
  const destination = String(req.body.destination || '').trim();
  const departure_time = String(req.body.departure_time || '').trim();
  const arrival_time = String(req.body.arrival_time || '').trim();
  const bus_type = String(req.body.bus_type || route.bus_type || 'Volvo AC Semi-Sleeper').trim();
  const boarding_point = req.body.boarding_point !== undefined ? String(req.body.boarding_point).trim() : (route.boarding_point || '');
  const frequency = req.body.frequency !== undefined ? String(req.body.frequency).trim() : (route.frequency || 'Daily');
  const fare = parseFloat(req.body.fare);
  const parsedSeats = parseInt(req.body.seats_available, 10);
  const seats_available = Number.isFinite(parsedSeats) && parsedSeats >= 0 ? parsedSeats : route.seats_available;
  const status = req.body.status === 'inactive' ? 'inactive' : 'active';

  if (!route_name || !origin || !destination || !departure_time || !arrival_time || !Number.isFinite(fare) || fare < 0) {
    return res.status(400).json({ error: 'Please complete all required route fields with a valid fare.' });
  }

  Object.assign(route, {
    route_name,
    origin,
    destination,
    departure_time,
    arrival_time,
    bus_type,
    boarding_point,
    frequency,
    fare,
    seats_available,
    status
  });
  saveDB(db);
  res.json({ success: true, route });
});

app.delete('/api/admin/routes/:id', requireAuth, (req, res) => {
  db = loadDB();
  const id = parseInt(req.params.id, 10);
  db.routes = db.routes.filter(r => r.id !== id);
  saveDB(db);
  res.json({ success: true });
});

// Bookings management
app.get('/api/admin/bookings', requireAuth, (req, res) => {
  db = loadDB();
  const bookings = db.bookings.map(b => {
    const route = db.routes.find(r => r.id === b.route_id);
    return {
      ...b,
      route_name: route ? route.route_name : 'Removed Route',
      origin: route ? route.origin : '',
      destination: route ? route.destination : ''
    };
  });
  bookings.sort((a, b) => new Date(b.booking_date) - new Date(a.booking_date));
  res.json(bookings);
});

app.put('/api/admin/bookings/:id', requireAuth, (req, res) => {
  db = loadDB();
  const id = parseInt(req.params.id, 10);
  const booking = db.bookings.find(b => b.id === id);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });

  const nextStatus = req.body.status;
  if (!['pending', 'confirmed', 'cancelled'].includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid booking status' });
  }

  const route = db.routes.find(r => r.id === booking.route_id);
  if (route) {
    if (booking.status !== 'cancelled' && nextStatus === 'cancelled') {
      route.seats_available += booking.seats;
    } else if (booking.status === 'cancelled' && nextStatus !== 'cancelled') {
      if (route.seats_available < booking.seats) {
        return res.status(400).json({ error: 'Not enough seats remaining to reinstate booking.' });
      }
      route.seats_available -= booking.seats;
    }
  }

  booking.status = nextStatus;
  saveDB(db);
  res.json({ success: true });
});

app.delete('/api/admin/bookings/:id', requireAuth, (req, res) => {
  db = loadDB();
  const id = parseInt(req.params.id, 10);
  const booking = db.bookings.find(b => b.id === id);
  if (booking) {
    if (booking.status !== 'cancelled') {
      const route = db.routes.find(r => r.id === booking.route_id);
      if (route) route.seats_available += booking.seats;
    }
    db.bookings = db.bookings.filter(b => b.id !== id);
    saveDB(db);
  }
  res.json({ success: true });
});

// Contacts
app.get('/api/admin/contacts', requireAuth, (req, res) => {
  db = loadDB();
  const sorted = [...db.contacts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(sorted);
});

app.put('/api/admin/contacts/:id/read', requireAuth, (req, res) => {
  db = loadDB();
  const contact = db.contacts.find(c => c.id === parseInt(req.params.id, 10));
  if (contact) {
    contact.is_read = true;
    saveDB(db);
  }
  res.json({ success: true });
});

app.delete('/api/admin/contacts/:id', requireAuth, (req, res) => {
  db = loadDB();
  db.contacts = db.contacts.filter(c => c.id !== parseInt(req.params.id, 10));
  saveDB(db);
  res.json({ success: true });
});

// Settings (whitelisted keys)
app.put('/api/admin/settings', requireAuth, (req, res) => {
  db = loadDB();
  const allowedKeys = ['company_name', 'tagline', 'phone', 'email', 'address', 'whatsapp', 'desktop_bg', 'mobile_bg'];
  for (const key of allowedKeys) {
    if (typeof req.body[key] === 'string') {
      db.settings[key] = req.body[key].trim();
    }
  }
  saveDB(db);
  res.json({ success: true, settings: db.settings });
});

// Background image upload (supports desktop or mobile)
app.post('/api/admin/upload-bg', requireAuth, (req, res) => {
  upload.single('background')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Image upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file uploaded' });
    }
    const target = req.body && req.body.target === 'mobile' ? 'mobile' : 'desktop';
    const publicPath = `/images/${req.file.filename}`;
    db = loadDB();
    if (target === 'mobile') {
      db.settings.mobile_bg = publicPath;
    } else {
      db.settings.desktop_bg = publicPath;
    }
    saveDB(db);
    res.json({ success: true, target, filename: req.file.filename, path: publicPath });
  });
});

// Reset background image back to provided defaults
app.post('/api/admin/reset-bg', requireAuth, (req, res) => {
  const target = req.body && req.body.target;
  db = loadDB();
  if (target === 'mobile') {
    db.settings.mobile_bg = DEFAULT_SETTINGS.mobile_bg;
  } else if (target === 'desktop') {
    db.settings.desktop_bg = DEFAULT_SETTINGS.desktop_bg;
  } else {
    db.settings.desktop_bg = DEFAULT_SETTINGS.desktop_bg;
    db.settings.mobile_bg = DEFAULT_SETTINGS.mobile_bg;
  }
  saveDB(db);
  res.json({ success: true, settings: db.settings });
});

// Dashboard stats
app.get('/api/admin/stats', requireAuth, (req, res) => {
  db = loadDB();
  res.json({
    totalRoutes: db.routes.filter(r => r.status === 'active').length,
    allRoutes: db.routes.length,
    totalBookings: db.bookings.length,
    pendingBookings: db.bookings.filter(b => b.status === 'pending').length,
    unreadMessages: db.contacts.filter(c => !c.is_read).length
  });
});

// ─── Serve HTML Pages ───────────────────────────────────────────

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'admin.html'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

// ─── Start Server ───────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\nNewwalia Travels server running at http://localhost:${PORT}`);
  console.log(`Admin panel: http://localhost:${PORT}/admin\n`);
});
