"""AD08 offline contributor tool: video -> vession.landmarks/1. Local only; nothing is uploaded.

  python -I tools/capture/extract.py VIDEO RIGHTS.json OUT.json [--model FILE] [--hands HAND_MODEL] [--from S] [--to S]

MediaPipe output is ESTIMATED landmarks, not measured skeletal motion. Only the body landmarks the retargeter uses are
kept: no face mesh, no images, and of the face points only the two ears (head tilt).
"""
import argparse, hashlib, json, os, sys

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

HERE = os.path.dirname(os.path.abspath(__file__))
KEEP = sorted(json.load(open(os.path.join(HERE, "rig-map.json"), encoding="utf-8"))["landmarks"].values())
RIGHTS_FIELDS = ("creator", "license", "licenseUrl", "sourceUrl", "consent", "permittedUses", "evidence", "retention")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("rights")
    ap.add_argument("out")
    ap.add_argument("--model", default="local/capture/pose_landmarker_full.task")
    ap.add_argument("--hands", help="hand landmarker model; hand points are recorded but not retargeted")
    ap.add_argument("--from", dest="start", type=float, default=0.0)
    ap.add_argument("--to", dest="end", type=float, default=40.0)
    a = ap.parse_args()

    with open(a.rights, encoding="utf-8") as f:
        rights = json.load(f)
    missing = [k for k in RIGHTS_FIELDS if not rights.get(k)]
    if missing:
        sys.exit("refused: the rights record lacks " + ", ".join(missing))
    if not 0 <= a.start < a.end <= a.start + 40:
        sys.exit("refused: the window must be 0..40 seconds")

    cap = cv2.VideoCapture(a.video)
    fps = cap.get(cv2.CAP_PROP_FPS)
    if not cap.isOpened() or not 1 <= fps <= 240:
        sys.exit("refused: the video cannot be read")

    base = mp_python.BaseOptions
    pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
        base_options=base(model_asset_path=a.model), running_mode=vision.RunningMode.VIDEO, num_poses=1))
    hands = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(
        base_options=base(model_asset_path=a.hands), running_mode=vision.RunningMode.VIDEO, num_hands=2)) if a.hands else None

    frames, index = [], 0
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        t = index / fps
        index += 1
        if t < a.start:
            continue
        if t > a.end:
            break
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
        ms = int(round(t * 1000))
        result = pose.detect_for_video(image, ms)
        frame = {"t": round(t - a.start, 4), "pose": None}
        if result.pose_world_landmarks:
            world = result.pose_world_landmarks[0]
            frame["pose"] = {str(i): [round(world[i].x, 4), round(world[i].y, 4), round(world[i].z, 4), round(world[i].visibility, 3)] for i in KEEP}
        if hands:
            found = hands.detect_for_video(image, ms)
            if found.hand_world_landmarks:
                frame["hands"] = [{"side": found.handedness[n][0].category_name, "points": [[round(p.x, 4), round(p.y, 4), round(p.z, 4)] for p in hand]}
                                  for n, hand in enumerate(found.hand_world_landmarks)]
        frames.append(frame)
    cap.release()
    if not frames:
        sys.exit("refused: no frames in the window")

    out = {
        "schema": "vession.landmarks/1",
        "source": {"kind": "video", "sha256": sha256(a.video), "window": [a.start, a.end]},
        "rights": rights,
        "tool": {"name": "mediapipe-pose-landmarker", "version": mp.__version__, "model": os.path.basename(a.model), "modelSha256": sha256(a.model)},
        "fps": round(fps, 4),
        "convention": "mediapipe world landmarks: metres, origin between hips, x image-right, y down, z away from camera; 4th value is visibility 0..1",
        "estimated": True,
        "frames": frames,
    }
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f)
    print(f"frames {len(frames)}, with a pose {sum(1 for x in frames if x['pose'])}, fps {fps:.2f}")


if __name__ == "__main__":
    main()
