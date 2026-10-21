# AI / Machine Learning Service

Python FastAPI microservice for contextual risk analysis, real-time safety scoring, and route risk prediction.

## Technology Stack

- **Framework**: FastAPI
- **Server**: Uvicorn
- **ML Libraries**: Scikit-learn, XGBoost, Random Forest
- **Data Processing**: NumPy, Pandas

## Getting Started

### Prerequisites

- Python 3.10 or higher
- pip and virtualenv

### Setup Virtual Environment

```bash
cd ai-service

# Create virtual environment
python -m venv .venv

# Activate virtual environment
# On Windows (PowerShell):
.venv\Scripts\Activate.ps1
# On Linux/macOS:
source .venv/bin/activate
```

### Install Dependencies

```bash
pip install -r requirements.txt
```

### Environment Configuration

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

### Running the Service

Start the FastAPI application with live reload:

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

- API Base URL: `http://localhost:8000`
- Interactive Swagger API Docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/health`
