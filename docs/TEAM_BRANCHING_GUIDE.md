# Team Branching & Collaboration Guide

This document guides the three team members on working independently on their respective branches without interfering with each other's code.

---

## Architecture & Responsibilities

| Role | Branch | Folder | Primary Tech | Scope |
| :--- | :--- | :--- | :--- | :--- |
| **Backend Engineer** | `backend` | `backend/` | Node.js, Express, MongoDB, Socket.IO | Server routes, controllers, DB models, WebSockets |
| **AI / ML Engineer** | `ai-model` | `ai-service/` | Python, FastAPI, Scikit-learn, XGBoost | ML inference API, route safety score, prediction models |
| **Frontend Engineer** | `frontend` | `mobile/` | React Native, TypeScript | Screens, navigation, maps integration, UI components |
| **Integration / Release** | `main` | Whole repo | All | Stable shared baseline and releases |

---

## Rules of Engagement

1. **Independent Directories**:
   - Each branch only contains its dedicated service directory.
   - Do NOT commit files for other services on your branch.
   - Never merge `backend` into `ai-model` or `frontend` directly.

2. **Isolated Dependency Management**:
   - Backend: Run commands inside `backend/` (`cd backend && npm install`).
   - AI Service: Run commands inside `ai-service/` (`cd ai-service && pip install -r requirements.txt`).
   - Mobile: Run commands inside `mobile/` (`cd mobile && npm install`).

3. **Merging to Main**:
   - Open a Pull Request from your branch into `main`.
   - Because each branch works in an isolated folder (`backend/`, `ai-service/`, `mobile/`), all three PRs can merge into `main` without merge conflicts.

4. **Handling Local Branch Switches**:
   - If one developer tests multiple branches locally on the same clone, Git will leave untracked ignored folders (like `node_modules` or `.venv`) on disk when switching.
   - To clean ignored untracked files when switching:
     ```bash
     git clean -fdX
     ```
   - Better yet: Each team member works only on their assigned branch or uses `git worktree`.
