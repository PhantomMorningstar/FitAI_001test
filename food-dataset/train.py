import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATASET = ROOT / "food.yaml"
CLASS_NAMES = ("burger", "pizza", "fried_chicken", "salad", "rice_chicken")
IMAGE_SUFFIXES = {".bmp", ".jpeg", ".jpg", ".png", ".tif", ".tiff", ".webp"}


def validate_split(split):
    images_dir = ROOT / "images" / split
    labels_dir = ROOT / "labels" / split
    if not images_dir.is_dir() or not labels_dir.is_dir():
        raise ValueError(f"Missing images/{split} or labels/{split} directory.")

    images = sorted(
        path for path in images_dir.rglob("*")
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
    )
    if not images:
        raise ValueError(f"No images found in images/{split}.")

    image_stems = {image.relative_to(images_dir).with_suffix("") for image in images}
    label_stems = {
        label.relative_to(labels_dir).with_suffix("")
        for label in labels_dir.rglob("*.txt")
        if label.is_file()
    }
    missing_labels = image_stems - label_stems
    orphan_labels = label_stems - image_stems
    if missing_labels:
        examples = ", ".join(str(item) for item in sorted(missing_labels)[:5])
        raise ValueError(f"{split} images are missing label files: {examples}")
    if orphan_labels:
        examples = ", ".join(str(item) for item in sorted(orphan_labels)[:5])
        raise ValueError(f"{split} labels have no matching images: {examples}")

    found_classes = set()
    for label in labels_dir.rglob("*.txt"):
        if not label.is_file():
            continue
        for line_number, line in enumerate(label.read_text(encoding="utf-8-sig").splitlines(), 1):
            fields = line.split()
            if not fields:
                continue
            if len(fields) != 5:
                raise ValueError(
                    f"{label}:{line_number} must contain class_id and four normalized box values."
                )
            try:
                class_id = int(fields[0])
                coordinates = [float(value) for value in fields[1:]]
            except ValueError as error:
                raise ValueError(f"{label}:{line_number} contains non-numeric label data.") from error
            if not 0 <= class_id < len(CLASS_NAMES):
                raise ValueError(f"{label}:{line_number} has unknown class_id {class_id}.")
            if any(not 0 <= value <= 1 for value in coordinates):
                raise ValueError(f"{label}:{line_number} has box values outside the 0-1 range.")
            center_x, center_y, width, height = coordinates
            if width == 0 or height == 0:
                raise ValueError(f"{label}:{line_number} has a zero-width or zero-height box.")
            if center_x - width / 2 < 0 or center_x + width / 2 > 1:
                raise ValueError(f"{label}:{line_number} has a box extending outside the image.")
            if center_y - height / 2 < 0 or center_y + height / 2 > 1:
                raise ValueError(f"{label}:{line_number} has a box extending outside the image.")
            found_classes.add(class_id)

    if split == "train":
        missing_classes = set(range(len(CLASS_NAMES))) - found_classes
        if missing_classes:
            names = ", ".join(CLASS_NAMES[index] for index in sorted(missing_classes))
            raise ValueError(f"Training labels do not contain these classes: {names}.")
    print(f"{split}: {len(images)} images, {len(found_classes)} classes labeled")


def main():
    parser = argparse.ArgumentParser(description="Train a YOLO food detector.")
    parser.add_argument("--model", default="yolo11n.pt", help="Ultralytics model or weights path.")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default=None, help="For example: cpu, 0, or 0,1.")
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="Check all dataset splits and labels without importing the training library.",
    )
    args = parser.parse_args()

    if args.epochs < 1 or args.imgsz < 32 or args.batch < 1:
        parser.error("--epochs and --batch must be positive; --imgsz must be at least 32.")

    for split in ("train", "val", "test"):
        validate_split(split)

    if args.validate_only:
        print("Dataset validation passed.")
        return

    from ultralytics import YOLO
    from yaml import safe_load

    with DATASET.open(encoding="utf-8") as dataset_file:
        dataset_config = safe_load(dataset_file)
    dataset_config["path"] = str(ROOT)

    model = YOLO(args.model)
    train_options = {
        "data": dataset_config,
        "epochs": args.epochs,
        "imgsz": args.imgsz,
        "batch": args.batch,
        "project": str(ROOT / "runs"),
        "name": "food-detect",
        "workers": 0,
        "exist_ok": True,
    }
    if args.device:
        train_options["device"] = args.device

    model.train(**train_options)
    best_weights = ROOT / "runs" / "food-detect" / "weights" / "best.pt"
    if not best_weights.is_file():
        raise FileNotFoundError(f"Training finished without producing {best_weights}.")

    best_model = YOLO(str(best_weights))
    best_model.val(data=dataset_config, split="test", imgsz=args.imgsz, workers=0)
    print(f"Best model saved to: {best_weights}")


if __name__ == "__main__":
    main()
