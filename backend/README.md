# Backend

Node.js API and real-time service for the safe route navigation system.

## Requirements

- Node.js 18 or newer
- npm

## Setup

```sh
npm install
```

Create a local `.env` file using `.env.example` as a template, then start the development server:

```sh
npm run dev
```

The API listens on `http://localhost:3000` by default. Check `GET /health` for service status. Socket.IO clients receive a `connection:ready` event when connected.

Use `npm start` to run without the development watcher.
