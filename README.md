# 🧬 DecoyDNA

A comprehensive **Decoy and Honeypot Management System** that monitors unauthorized access attempts, tracks threat actors, and provides real-time alerts with geolocation intelligence.

---

## 📋 Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [API Documentation](#api-documentation)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

---

## ✨ Features

### 🎯 Core Functionality
- **Beacon Management** - Deploy and manage monitoring beacons across your infrastructure
- **Alert System** - Real-time alerts with WebSocket support for instant notifications
- **Token Management** - Secure API tokens for authentication and authorization
- **Geolocation Tracking** - Track threat actors by their geographical location
- **File Generation** - Create honeypot files (DOCX, PDF, XLSX) with tracking capabilities
- **Report Generation** - Comprehensive security reports with detailed analytics

### 🔐 Security Features
- JWT-based authentication
- Rate limiting on API endpoints
- Helmet.js for HTTP header security
- Password encryption with bcryptjs
- Email notifications for alerts
- User Agent parsing for threat analysis

### 📊 Monitoring & Analytics
- Real-time dashboard with live metrics
- Activity tracking and audit logs
- Threat severity classification
- User statistics and analytics
- Interactive geographical visualization

### 🎨 User Interface
- Modern React-based frontend
- Tailwind CSS for responsive design
- Real-time socket.io updates
- Interactive charts and graphs
- Mobile-friendly design

---

## 🛠 Tech Stack

### Backend
- **Runtime**: Node.js
- **Language**: TypeScript
- **Framework**: Express.js
- **Database**: Prisma ORM (with PostgreSQL/MySQL)
- **Real-time**: Socket.io
- **Authentication**: JWT (jsonwebtoken)
- **Security**: Helmet.js, bcryptjs, express-rate-limit
- **File Processing**: pdf-lib, docx, xlsx, jszip
- **Email**: Nodemailer

### Frontend
- **Framework**: React 18
- **Language**: TypeScript
- **Build Tool**: Vite
- **Styling**: Tailwind CSS
- **HTTP Client**: Axios
- **Real-time**: Socket.io Client
- **State Management**: React Query
- **Routing**: React Router
- **UI Components**: Lucide React, Framer Motion
- **Visualization**: Recharts, Leaflet Maps

---

## 📁 Project Structure

```
DecoyDNA/
├── backend/                    # Express.js backend server
│   ├── src/
│   │   ├── index.ts           # Application entry point
│   │   ├── lib/
│   │   │   └── prisma.ts      # Database client
│   │   ├── middleware/
│   │   │   └── auth.ts        # JWT authentication middleware
│   │   ├── routes/            # API endpoints
│   │   │   ├── auth.ts        # Authentication routes
│   │   │   ├── alerts.ts      # Alert management
│   │   │   ├── beacon.ts      # Beacon management
│   │   │   ├── tokens.ts      # API token management
│   │   │   ├── stats.ts       # Statistics endpoints
│   │   │   ├── settings.ts    # User settings
│   │   │   └── setup.ts       # Initial setup
│   │   ├── services/          # Business logic
│   │   │   ├── emailService.ts
│   │   │   ├── fileGenerator.ts
│   │   │   ├── geoip.ts
│   │   │   ├── ipMatcher.ts
│   │   │   ├── reportGenerator.ts
│   │   │   └── tunnelManager.ts
│   │   └── socket/
│   │       └── alertEmitter.ts # Real-time alert broadcasting
│   ├── prisma/
│   │   └── schema.prisma      # Database schema
│   ├── package.json
│   └── tsconfig.json
│
├── frontend/                   # React frontend application
│   ├── src/
│   │   ├── main.tsx           # Application entry point
│   │   ├── App.tsx            # Root component
│   │   ├── components/        # React components
│   │   │   ├── Layout.tsx
│   │   │   ├── RiskBadge.tsx
│   │   │   ├── ChipInput.tsx
│   │   │   ├── CreateTokenModal.tsx
│   │   │   └── CountryFlag.tsx
│   │   ├── pages/             # Page components
│   │   │   ├── Dashboard.tsx
│   │   │   ├── Alerts.tsx
│   │   │   ├── Tokens.tsx
│   │   │   ├── Settings.tsx
│   │   │   ├── Trail.tsx
│   │   │   └── Login.tsx
│   │   ├── hooks/
│   │   │   └── useSocket.ts   # Socket.io integration
│   │   └── lib/
│   │       └── api.ts         # API client
│   ├── package.json
│   ├── vite.config.ts
│   └── tsconfig.json
│
├── diagrams/                   # UML & architecture diagrams
│   ├── activity.puml
│   ├── class.puml
│   ├── sequence.puml
│   └── usecase.puml
│
└── README.md
```

---

## 📋 Prerequisites

Before you begin, ensure you have:

- **Node.js** (v18 or higher)
- **npm** or **yarn** package manager
- **PostgreSQL** or **MySQL** database
- **Git** for version control

---

## 🚀 Installation

### 1. Clone the Repository

```bash
git clone https://github.com/shubham5665/DecoyDNA.git
cd DecoyDNA
```

### 2. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Generate Prisma client
npm run db:generate

# Push database schema
npm run db:push

# Start development server
npm run dev
```

The backend will run on `http://localhost:5000` (or your configured port)

### 3. Frontend Setup

```bash
cd ../frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

The frontend will run on `http://localhost:3000`

---

## ⚙️ Configuration

### Environment Variables

Create a `.env` file in the `backend/` directory:

```env
# Database
DATABASE_URL="postgresql://user:password@localhost:5432/decoydna"

# Server
PORT=5000
NODE_ENV=development

# JWT
JWT_SECRET=your_jwt_secret_key_here

# Email (optional)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password

# Geolocation API (optional)
GEOIP_API_KEY=your_api_key

# Frontend URL
FRONTEND_URL=http://localhost:3000
```

Create a `.env` file in the `frontend/` directory:

```env
VITE_API_URL=http://localhost:5000
```

---

## 💻 Usage

### Starting Development Servers

**Terminal 1 - Backend:**
```bash
cd backend
npm run dev
```

**Terminal 2 - Frontend:**
```bash
cd frontend
npm run dev
```

### Building for Production

**Backend:**
```bash
cd backend
npm run build
npm start
```

**Frontend:**
```bash
cd frontend
npm run build
npm run preview
```

---

## 📚 API Documentation

### Authentication Endpoints
- `POST /auth/login` - User login
- `POST /auth/register` - User registration
- `POST /auth/refresh` - Refresh JWT token

### Alert Management
- `GET /alerts` - Get all alerts
- `POST /alerts` - Create new alert
- `GET /alerts/:id` - Get alert details
- `DELETE /alerts/:id` - Delete alert

### Beacon Management
- `GET /beacon` - Get all beacons
- `POST /beacon` - Deploy new beacon
- `PUT /beacon/:id` - Update beacon
- `DELETE /beacon/:id` - Remove beacon

### Token Management
- `GET /tokens` - Get all API tokens
- `POST /tokens` - Create new token
- `DELETE /tokens/:id` - Revoke token

### Statistics
- `GET /stats` - Get system statistics
- `GET /stats/threats` - Get threat metrics

---

## 🔧 Development

### Project Scripts

**Backend:**
```bash
npm run dev          # Start development server with auto-reload
npm run build        # Build TypeScript to JavaScript
npm start            # Run production build
npm run db:push      # Sync database schema
npm run db:generate  # Generate Prisma client
npm run db:studio    # Open Prisma Studio GUI
```

**Frontend:**
```bash
npm run dev          # Start Vite development server
npm run build        # Build for production
npm run preview      # Preview production build locally
```

### Code Style

- TypeScript for type safety
- ESLint for code quality
- Prettier for code formatting

---

## 🤝 Contributing

We welcome contributions! Please follow these steps:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Make your changes
4. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
5. Push to the branch (`git push origin feature/AmazingFeature`)
6. Open a Pull Request

---

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

---

## 📞 Support

For issues and questions:
- Open an [GitHub Issue](https://github.com/shubham5665/DecoyDNA/issues)
- Check existing documentation and FAQs

---

## 🙏 Acknowledgments

- Socket.io for real-time communication
- Prisma for database ORM
- React and Express.js communities

---

**Made with ❤️ for cybersecurity**
