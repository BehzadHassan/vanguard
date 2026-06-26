import cv2
import threading
import time

class VideoStream:
    """
    Threaded video stream to capture frames from a camera or RTSP stream
    in the background. This ensures the buffer is always consumed and we
    always get the most recent frame, avoiding lag.
    """
    def __init__(self, src=0):
        self.stream = cv2.VideoCapture(src)
        if not self.stream.isOpened():
            raise ValueError(f"Could not open video source {src}")
        
        # Set a read timeout so stream.read() doesn't block forever on shutdown
        self.stream.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        
        # Read native resolution
        self.width = int(self.stream.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.height = int(self.stream.get(cv2.CAP_PROP_FRAME_HEIGHT))
        self.native_fps = self.stream.get(cv2.CAP_PROP_FPS) or 30.0
        
        self.grabbed, self.frame = self.stream.read()
        self.stopped = False
        self.lock = threading.Lock()
        
        # FPS tracking
        self._frame_count = 0
        self._fps_start = time.time()
        self.measured_fps = 0.0

    def start(self):
        t = threading.Thread(target=self.update, args=())
        t.daemon = True
        t.start()
        return self

    def update(self):
        start_time = time.time()
        frame_idx = 0
        
        while not self.stopped:
            try:
                grabbed, frame = self.stream.read()
                frame_idx += 1
            except Exception:
                break
            
            if self.stopped:
                break
            
            # If source is a file and we reached the end, loop it
            if not grabbed:
                try:
                    self.stream.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    grabbed, frame = self.stream.read()
                    start_time = time.time()
                    frame_idx = 1
                except Exception:
                    break
            
            # 1x Playback Pacing: force video files to play at their actual speed
            # rather than blazing through as fast as the CPU allows
            if self.native_fps > 0:
                expected_time = frame_idx / self.native_fps
                elapsed = time.time() - start_time
                if expected_time > elapsed:
                    time.sleep(expected_time - elapsed)
            
            with self.lock:
                self.grabbed = grabbed
                self.frame = frame
                self._frame_count += 1
                
                # Calculate real FPS every second
                elapsed_fps = time.time() - self._fps_start
                if elapsed_fps >= 1.0:
                    self.measured_fps = self._frame_count / elapsed_fps
                    self._frame_count = 0
                    self._fps_start = time.time()
            
            # Additional small throttle to prevent busy-looping
            time.sleep(0.002)

    def read(self):
        with self.lock:
            if self.frame is not None:
                return self.grabbed, self.frame.copy()
            return self.grabbed, None
    
    def get_fps(self):
        with self.lock:
            return round(self.measured_fps, 1)

    def get_resolution(self):
        return f"{self.width}x{self.height}"

    def stop(self):
        self.stopped = True
        time.sleep(0.2)  # allow thread to exit cleanly
        try:
            self.stream.release()
        except Exception:
            pass
