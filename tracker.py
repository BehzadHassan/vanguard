from ultralytics import YOLO
import os

class PersonTracker:
    def __init__(self, model_path="yolov8n.pt"):
        """
        Initializes the YOLOv8 model for person detection and tracking.
        Uses BoT-SORT with ReID for robust re-identification after occlusion.
        """
        self.model = YOLO(model_path)
        
        # Path to our custom BoT-SORT config with ReID enabled
        self.tracker_config = os.path.join(
            os.path.dirname(os.path.abspath(__file__)), 
            "botsort_reid.yaml"
        )

    def track(self, frame, conf=0.25):
        """
        Runs YOLOv8 inference with BoT-SORT + ReID tracking.
        
        BoT-SORT advantages over ByteTrack:
        - Appearance-based re-identification (ReID) using a lightweight CNN
        - Better handling of occlusions (person walks behind obstacle)
        - Global motion compensation (handles camera shake)
        - Longer track memory (150 frame buffer = ~5 sec)
        
        Args:
            frame: BGR image from OpenCV
            conf: minimum detection confidence threshold
        Returns:
            Single Results object with boxes and track IDs
        """
        results = self.model.track(
            frame, 
            persist=True, 
            classes=[0],              # Person class only
            tracker=self.tracker_config,  # Our custom BoT-SORT + ReID config
            verbose=False,
            conf=conf,
            iou=0.5,                  # NMS IoU threshold
        )
        return results[0]
