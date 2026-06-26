import cv2
import time
import threading
import numpy as np
import io
import os
import shutil
import logging
import signal
import sys

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel
from typing import Optional

from video_stream import VideoStream
from tracker import PersonTracker
from visualizer import Visualizer

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("vanguard")

app = FastAPI(title="VANGUARD Surveillance API")

# Global shutdown flag — checked by all loops
_shutting_down = False

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class AppState:
    def __init__(self):
        self.lock = threading.Lock()  # BUG-1 fix: thread safety
        self.run_tracking = False
        self.stream: Optional[VideoStream] = None
        self.tracker: Optional[PersonTracker] = None
        self.visualizer: Optional[Visualizer] = None
        self.latest_frame: Optional[bytes] = None
        self.video_source = "0"
        self.current_mode = "raw"  # 'raw', 'yolo', 'track'
        self.confidence = 0.25     # ENH-3: configurable confidence
        self.person_count = 0      # ENH-6: live person count
        self.compute_fps = 0.0     # The actual processing framerate
        self._tracking_thread: Optional[threading.Thread] = None

state = AppState()

class ConfigRequest(BaseModel):
    video_source: Optional[str] = None
    mode: Optional[str] = None
    confidence: Optional[float] = None

@app.get("/api/config")
def get_config():
    with state.lock:
        return {
            "video_source": state.video_source,
            "mode": state.current_mode,
            "is_running": state.run_tracking,
            "confidence": state.confidence
        }

@app.post("/api/config")
def set_config(config: ConfigRequest):
    if config.video_source is not None:
        state.video_source = config.video_source
    if config.confidence is not None:
        state.confidence = max(0.05, min(1.0, config.confidence))
    if config.mode is not None:
        if config.mode not in ["raw", "yolo", "track"]:
            raise HTTPException(status_code=400, detail="Invalid mode. Use: raw, yolo, track")
        
        # Set the mode immediately (this is fast)
        state.current_mode = config.mode
        # The actual model loading is deferred to the tracking_loop 
        # so we can show a Loading overlay on the video feed.
                
    return {"status": "success"}

@app.post("/api/upload_video")
def upload_video(file: UploadFile = File(...)):
    os.makedirs("uploads", exist_ok=True)
    # Sanitize filename
    safe_name = file.filename.replace(" ", "_").replace("..", "")
    file_path = os.path.join("uploads", safe_name)
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
        
    state.video_source = str(os.path.abspath(file_path))
    logger.info(f"Video uploaded: {state.video_source}")
    
    # If stream is running, restart it to use the new file
    if state.run_tracking:
        _do_stop()
        time.sleep(0.3)
        _do_start()
        
    return {"status": "success", "video_source": state.video_source}

@app.post("/api/start")
def start_tracking():
    if state.run_tracking:
        return {"status": "already running"}
    
    try:
        _do_start()
    except ValueError as e:
        # BUG-2 fix: return meaningful error instead of 500
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to start: {str(e)}")
        
    return {"status": "started"}

@app.post("/api/stop")
def stop_tracking():
    _do_stop()
    return {"status": "stopped"}

def _do_start():
    """Internal start logic, can raise ValueError."""
    try:
        vid_src = int(state.video_source)
    except ValueError:
        vid_src = state.video_source
        
    logger.info(f"Starting stream from: {vid_src}")
    stream = VideoStream(vid_src).start()
    
    with state.lock:
        state.stream = stream
        state.visualizer = Visualizer()
        state.run_tracking = True
        state.latest_frame = None
        state.person_count = 0
    
    t = threading.Thread(target=tracking_loop, daemon=True)
    state._tracking_thread = t
    t.start()
    logger.info("Tracking loop started.")

def _do_stop():
    """Internal stop logic. Safely cleans up all resources."""
    state.run_tracking = False
    
    # Wait for tracking thread to finish
    if state._tracking_thread and state._tracking_thread.is_alive():
        state._tracking_thread.join(timeout=2.0)
    
    with state.lock:  # BUG-3 fix: null out all state
        if state.stream:
            state.stream.stop()
        state.stream = None
        state.visualizer = None
        state.latest_frame = None
        state.person_count = 0
        state._tracking_thread = None
        state.tracker = None
    
    logger.info("System stopped and cleaned up.")

def _force_shutdown():
    """Called on app shutdown event or Ctrl+C. Stops everything."""
    global _shutting_down
    _shutting_down = True
    _do_stop()
    logger.info("VANGUARD shutdown complete.")

@app.on_event("shutdown")
def on_shutdown():
    _force_shutdown()

def tracking_loop():
    
    # Compute FPS tracking variables
    compute_frame_count = 0
    compute_fps_start = time.time()
    
    while state.run_tracking and not _shutting_down:
        stream = state.stream
        if stream is None:
            break
            
        ret, frame = stream.read()
        if not ret or frame is None:
            time.sleep(0.01)
            continue
            
        # Read state directly
        current_mode = state.current_mode
        visualizer = state.visualizer
        conf = state.confidence
        
        if visualizer is None:
            break
        
        # If we need the model but don't have it, show loading text and load it
        if current_mode in ["yolo", "track"] and state.tracker is None:
            loading_frame = frame.copy()
            text = "INITIALIZING AI ENGINE (DOWNLOADING WEIGHTS)..."
            (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 1.0, 2)
            h, w = loading_frame.shape[:2]
            cv2.rectangle(loading_frame, (w//2 - tw//2 - 10, h//2 - th//2 - 10), (w//2 + tw//2 + 10, h//2 + th//2 + 10), (0, 0, 0), -1)
            cv2.putText(loading_frame, text, (w//2 - tw//2, h//2 + th//2), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 255, 255), 2)
            
            # Flush loading frame to stream before blocking on model load
            ret, buffer = cv2.imencode('.jpg', loading_frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
            if ret:
                state.latest_frame = buffer.tobytes()
                
            logger.info("Loading YOLOv8 + ReID model in tracking loop...")
            try:
                tracker = PersonTracker("yolov8n.pt")
                import numpy as np
                tracker.track(np.zeros((640, 640, 3), dtype=np.uint8), conf=0.5)
                state.tracker = tracker
                logger.info("Model loaded and warmed up.")
            except Exception as e:
                logger.error(f"Failed to load model: {e}")
                state.current_mode = "raw"  # fallback
            continue

        tracker = state.tracker
        
        # Always produce a frame, even if inference fails
        annotated_frame = frame
        count = 0
        
        if tracker is not None and current_mode in ["yolo", "track"]:
            try:
                results = tracker.track(frame, conf=conf)
                annotated_frame, count = visualizer.draw_camera_frame(frame, results, mode=current_mode)
            except Exception as e:
                logger.warning(f"Inference error: {e}")
                annotated_frame, count = visualizer.draw_camera_frame(frame, None, mode="raw")
        else:
            annotated_frame, count = visualizer.draw_camera_frame(frame, None, mode="raw")
        
        state.person_count = count

        ret, buffer = cv2.imencode('.jpg', annotated_frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if ret:
            state.latest_frame = buffer.tobytes()
            
        # Update Compute FPS
        compute_frame_count += 1
        elapsed_compute = time.time() - compute_fps_start
        if elapsed_compute >= 1.0:
            state.compute_fps = compute_frame_count / elapsed_compute
            compute_frame_count = 0
            compute_fps_start = time.time()
            
        time.sleep(0.01)

def generate_video():
    while not _shutting_down:
        if state.latest_frame is not None and state.run_tracking:
            yield (b'--frame\r\n'
                   b'Content-Type: image/jpeg\r\n\r\n' + state.latest_frame + b'\r\n')
            time.sleep(0.033)
        else:
            time.sleep(0.1)

@app.get("/api/video_feed")
def video_feed():
    return StreamingResponse(generate_video(), media_type="multipart/x-mixed-replace; boundary=frame")

# ENH-6: Live stats endpoint
@app.get("/api/stats")
def get_stats():
    fps = 0.0
    resolution = "N/A"
    if state.stream:
        fps = state.stream.get_fps()
        resolution = state.stream.get_resolution()
    return {
        "fps": fps,                 # Source Playback FPS
        "compute_fps": state.compute_fps, # Backend Processing FPS
        "resolution": resolution,
        "person_count": state.person_count,
        "mode": state.current_mode,
        "is_running": state.run_tracking,
    }

# ENH-2: Snapshot endpoint
@app.get("/api/snapshot")
def get_snapshot():
    if state.latest_frame is None:
        raise HTTPException(status_code=404, detail="No frame available")
    return Response(
        content=state.latest_frame,
        media_type="image/jpeg",
        headers={"Content-Disposition": "attachment; filename=snapshot.jpg"}
    )

if __name__ == "__main__":
    import uvicorn
    
    def handle_exit(sig, frame):
        logger.info(f"Received signal {sig}, shutting down...")
        _force_shutdown()
        sys.exit(0)
    
    signal.signal(signal.SIGINT, handle_exit)
    signal.signal(signal.SIGTERM, handle_exit)
    
    uvicorn.run(app, host="0.0.0.0", port=8000)
