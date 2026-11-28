# EduBot Backend API

Production-ready Express + MongoDB REST API for **EduBot**, powering authentication, multi-turn AI tutoring via OpenRouter, image OCR via OCR.space, PDF text extraction, and user profile management.

## Live Deployment

- **Production API:** `https://edubot-backend-3.onrender.com`
- **Frontend:** `https://edubot-assist.vercel.app`

## Key Features

- **Authentication & Password Recovery:** JWT auth, normalized email handling, bcrypt password hashing, and token-based password reset (`/api/auth/forgot-password` & `/api/auth/reset-password/:token`).
- **Multi-turn AI Tutoring:** Contextual tutoring via OpenRouter (`POST /api/chat`) with subject specialization and persistent MongoDB chat history.
- **Document & Image Q&A:** Safe Multer disk uploads (`10 MB` limit, MIME filtering, auto-created `uploads/` directory, guaranteed temp-file cleanup) for PDFs (`pdf-parse`) and images (`ocr.space`).
- **Security & Reliability:** `helmet` headers, configurable CORS (`FRONTEND_URL` + `FRONTEND_URL_PROD` + `FRONTEND_URL_LOCAL`), route rate limiting, `/api/health` readiness probe, centralized JSON error handling, and graceful shutdown.

## Local Setup

```bash
npm install
cp .env.example .env
# Fill in your MongoDB, JWT, OpenRouter, and OCR keys in .env
npm run dev
```

## Scripts

- `npm start` — Run production server (`node server.js`)
- `npm run dev` — Run development server with `nodemon`
- `npm run lint` — Run ESLint across the codebase
- `npm test` — Run self-contained Jest + Supertest suite

## API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Basic liveness check |
| `GET` | `/api/health` | Public | Readiness & database connection status |
| `POST` | `/api/auth/signup` | Public | Register a new user |
| `POST` | `/api/auth/login` | Public | Authenticate user and return JWT |
| `POST` | `/api/auth/forgot-password` | Public | Generate password reset token |
| `POST` | `/api/auth/reset-password/:token` | Public | Reset password with valid token |
| `GET` | `/api/chat/history` | Bearer | Fetch user's chat history |
| `DELETE` | `/api/chat/history` | Bearer | Clear user's chat history |
| `POST` | `/api/chat` | Bearer | Send message and receive AI reply |
| `POST` | `/api/chat/image` | Bearer | Upload image for OCR + AI explanation |
| `POST` | `/api/chat/pdf` | Bearer | Upload PDF for text extraction + AI explanation |
| `PUT` | `/api/user/update-profile` | Bearer | Update user name, email, or avatar |
| `POST` | `/api/user/change-password` | Bearer | Change current password |
| `DELETE` | `/api/user/delete-account` | Bearer | Delete user account and chat history |
| `POST` | `/api/user/upload-avatar` | Bearer | Upload custom avatar image |
