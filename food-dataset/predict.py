import argparse
from pathlib import Path

from ultralytics import YOLO


ROOT = Path(__file__).resolve().parent
DEFAULT_WEIGHTS = ROOT / "runs" / "food-detect" / "weights" / "best.pt"


def main():
    parser = argparse.ArgumentParser(description="Run the trained food detector on an image.")
    parser.add_argument("source", help="Path to an image, video, or folder to predict on.")
    parser.add_argument("--weights", default=str(DEFAULT_WEIGHTS), help="Path to trained .pt weights.")
    parser.add_argument("--conf", type=float, default=0.25, help="Minimum detection confidence.")
    args = parser.parse_args()

    weights = Path(args.weights)
    if not weights.is_file():
        parser.error(f"Model weights not found: {weights}. Train the model first.")
    if not 0 <= args.conf <= 1:
        parser.error("--conf must be between 0 and 1.")

    model = YOLO(str(weights))
    model.predict(
        source=args.source,
        conf=args.conf,
        save=True,
        project=str(ROOT / "runs"),
        name="food-predict",
        exist_ok=True,
    )


if __name__ == "__main__":
    main()
