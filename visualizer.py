import cv2
import numpy as np
from collections import deque

class Visualizer:
    def __init__(self):
        # Generate stable random colors for up to 1000 track IDs
        np.random.seed(42)
        self.colors = np.random.randint(0, 255, (1000, 3)).tolist()
        # Keep track of center points for trailing lines
        # dict mapping track_id -> deque of (x,y)
        self.track_history = {} 

    def draw_camera_frame(self, frame, tracking_results, mode="raw"):
        """
        Draws overlays on the camera frame depending on the mode.
        mode can be 'raw', 'yolo', or 'track'
        Returns (annotated_frame, person_count)
        """
        annotated_frame = frame.copy()
        person_count = 0
        
        if mode == "raw":
            return annotated_frame, 0
        
        if tracking_results is None:
            return annotated_frame, 0
            
        if tracking_results.boxes is None or len(tracking_results.boxes) == 0:
            return annotated_frame, 0
        
        boxes = tracking_results.boxes.xyxy.cpu().numpy()
        has_ids = tracking_results.boxes.id is not None
        track_ids = tracking_results.boxes.id.int().cpu().tolist() if has_ids else [None] * len(boxes)
        
        # Get confidence scores if available
        confs = tracking_results.boxes.conf.cpu().numpy() if tracking_results.boxes.conf is not None else [1.0] * len(boxes)
        
        person_count = len(boxes)

        for box, track_id, conf in zip(boxes, track_ids, confs):
            x1, y1, x2, y2 = map(int, box)
            
            if mode == "yolo" or track_id is None:
                # Draw YOLO boxes with confidence
                cv2.rectangle(annotated_frame, (x1, y1), (x2, y2), (0, 255, 0), 2)
                label = f"Person {conf:.0%}"
                
                # Label background
                (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
                cv2.rectangle(annotated_frame, (x1, max(0, y1 - th - 8)), (x1 + tw + 4, max(0, y1 - 2)), (0, 255, 0), -1)
                cv2.putText(annotated_frame, label, (x1 + 2, max(0, y1 - 5)), 
                            cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1)
                            
            elif mode == "track":
                color = self.colors[track_id % len(self.colors)]
                
                # Compute bottom-center for trailing line
                cx = int((x1 + x2) / 2)
                cy = y2
                
                if track_id not in self.track_history:
                    self.track_history[track_id] = deque(maxlen=50)
                self.track_history[track_id].append((cx, cy))
                
                # Draw trailing line with fade effect
                pts = list(self.track_history[track_id])
                for i in range(1, len(pts)):
                    if pts[i-1] is None or pts[i] is None:
                        continue
                    # Fade: older points are thinner
                    thickness = max(1, int(3 * (i / len(pts))))
                    alpha = i / len(pts)
                    fade_color = [int(c * alpha) for c in color]
                    cv2.line(annotated_frame, pts[i-1], pts[i], fade_color, thickness)
                    
                # Draw bounding box & ID
                cv2.rectangle(annotated_frame, (x1, y1), (x2, y2), color, 2)
                label = f"ID:{track_id} {conf:.0%}"
                (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
                cv2.rectangle(annotated_frame, (x1, max(0, y1 - th - 8)), (x1 + tw + 4, max(0, y1 - 2)), color, -1)
                cv2.putText(annotated_frame, label, (x1 + 2, max(0, y1 - 5)), 
                            cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1)
                            
        # Cleanup stale tracks (BUG-4 fix: guard against None)
        if mode == "track" and has_ids:
            active_ids = set(tracking_results.boxes.id.int().cpu().tolist())
            stale = [tid for tid in self.track_history.keys() if tid not in active_ids]
            for tid in stale:
                del self.track_history[tid]
                
        return annotated_frame, person_count
