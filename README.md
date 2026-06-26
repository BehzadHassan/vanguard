# VANGUARD CCTV Tracking System

VANGUARD is a modern, high-performance CCTV surveillance and people-tracking application. It features a FastAPI-based AI backend and a sleek Next.js dashboard for real-time video streaming, telemetry, and tracking configuration.

> [!NOTE]
> **Project Scope:** This repository represents just one component of a much larger, complete CCTV surveillance pipeline. The final system will be significantly more expansive and is being designed to handle real-time tracking and inference across multiple cameras simultaneously.

## Features
- **YOLOv8 Detection:** High-accuracy person detection.
- **BoT-SORT + ReID Tracking:** Advanced multi-object tracking with appearance-based re-identification to handle occlusions.
- **Real-Time Telemetry:** Live FPS, resolution, and person-count monitoring.
- **Dynamic Configuration:** Switch between raw passthrough, YOLO detection, and full tracking on the fly.
- **Modern Dashboard:** Built with Next.js and Tailwind CSS for a premium, cyberpunk-inspired UI.

## Screenshots

### Dashboard Interface
![Dashboard UI](ss/Screenshot%202026-06-26%20222441.png)

### Tracking Engine Active
![Tracking Mode](ss/Screenshot%202026-06-26%20222416.png)

## Tech Stack
- **Backend:** FastAPI, OpenCV, Ultralytics (YOLOv8)
- **Frontend:** Next.js (React), Tailwind CSS, Lucide Icons

---

## Setup & Installation

### 1. Backend (AI Inference Engine)
The backend is a FastAPI application that processes the video stream and provides HTTP APIs and an MJPEG stream.

```bash
# Clone the repository
git clone https://github.com/BehzadHassan/vanguard.git
cd vanguard

# Install Python dependencies
pip install -r requirements.txt

# Start the FastAPI server
python api_server.py
```
The backend will run on `http://localhost:8000`.

### 2. Frontend (Dashboard)
The frontend is a Next.js application that provides the operator dashboard.

```bash
# Navigate to the frontend directory
cd frontend

# Install Node dependencies
npm install

# Start the Next.js development server
npm run dev
```
The dashboard will be available at `http://localhost:3000`.
