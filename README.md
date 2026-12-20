# AI-Based Context-Aware Safe Route Navigation System

An AI-based mobile application designed to provide safety-oriented route navigation using contextual risk analysis, real-time crowd intelligence, dynamic rerouting, and emergency assistance.

## Demo status

This project is a demo/prototype suitable for presentations and functional
walkthroughs. OpenStreetMap-based routing (OSRM) provides driving routes, but safety scoring is not
integrated, and live safety monitoring and emergency alerts are not configured.
Do not rely on it for real-world safety decisions.

## Setup
See [the setup guide](docs/SETUP_GUIDE.md) for Firebase, MongoDB, service startup, facilities,
mobile configuration, and reviewer setup. See [the data-source guide](docs/DATA_SOURCES.md) for
the limits of publicly available crime data and the benchmark workflow.

## Project Structure

- `mobile/` - React Native mobile application (Frontend)
- `backend/` - Node.js and Express backend (API & WebSockets)
- `ai-service/` - Python FastAPI microservice (AI/ML Risk Engine)
- `docs/` - Project documentation and API specifications

## Team Branches & Workflow

The repository is structured into 3 independent branches to allow 3 team members to work completely in parallel without conflicts:

| Component | Branch | Dedicated Folder | Tech Stack | Lead / Scope |
| :--- | :--- | :--- | :--- | :--- |
| **Backend** | [`backend`](https://github.com/Mouleeshwaran2006/-AI-Based-Context-Aware-Safe-Route-Navigation-System-/tree/backend) | `backend/` | Node.js, Express, MongoDB, Socket.IO | APIs, Auth, Navigation & Safety WebSockets |
| **AI / ML** | [`ai-model`](https://github.com/Mouleeshwaran2006/-AI-Based-Context-Aware-Safe-Route-Navigation-System-/tree/ai-model) | `ai-service/` | Python, FastAPI, Scikit-learn, XGBoost | Risk scoring, contextual ML models |
| **Frontend** | [`frontend`](https://github.com/Mouleeshwaran2006/-AI-Based-Context-Aware-Safe-Route-Navigation-System-/tree/frontend) | `mobile/` | React Native, TypeScript | Mobile UI, Map interface, Real-time navigation |
| **Main** | `main` | Root project | All | Shared project template & integrated releases |

### Developer Guidelines

1. **Work Only in Your Dedicated Branch**:
   - Backend Developer checks out `backend`.
   - AI / ML Developer checks out `ai-model`.
   - Mobile Frontend Developer checks out `frontend`.

2. **No Cross-Component Clutter**:
   - Each branch contains only the folder and configuration for that specific service.
   - Do not commit backend code into `ai-model`, or AI code into `backend`, or mobile code into `backend`.

3. **Switching Branches Locally**:
   - If switching between branches locally in the same folder, clean untracked or ignored dependency directories (`node_modules`, `.venv`) if you want a clean view:
     ```bash
     git clean -fdX
     ```
   - Alternatively, clone separate directories for each member or use `git worktree`.

4. **Integration into `main`**:
   - When features are tested and ready for release, open a Pull Request from your branch (`backend`, `ai-model`, or `frontend`) into `main`.
   - Because each branch works in its own separate directory (`backend/`, `ai-service/`, `mobile/`), all three PRs will merge cleanly without conflicts.

## Technology Stack

### Mobile (Frontend)
- React Native
- TypeScript
- React Navigation
- OpenStreetMap, OSRM, Nominatim, Leaflet (all free, no API key)

### Backend
- Node.js
- Express.js
- MongoDB Atlas
- Socket.IO
- Firebase Cloud Messaging

### AI / ML
- Python 3.10+
- FastAPI & Uvicorn
- Scikit-learn
- XGBoost
- Random Forest
- NumPy & Pandas

### External Services
- OpenStreetMap, OSRM, Nominatim (free; no billing)
- Firebase
- MongoDB Atlas