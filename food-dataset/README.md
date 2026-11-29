# YOLO food detector

This folder contains a training pipeline for the five agreed food classes:

| Class ID | Class name |
| --- | --- |
| 0 | `burger` |
| 1 | `pizza` |
| 2 | `fried_chicken` |
| 3 | `salad` |
| 4 | `rice_chicken` |

The model detects food regions and class labels. It does not measure real-world
portion size or determine calories from an image.

## Dataset layout

Add your own licensed, annotated images to these folders:

```text
food-dataset/
  images/
    train/
    val/
    test/
  labels/
    train/
    val/
    test/
```

Every image must have a matching YOLO `.txt` label file with the same relative
path and filename. Each non-empty line uses:

```text
class_id center_x center_y width height
```

The four box values must be normalized to the 0-1 range. Class IDs must match
the table above. Empty label files are valid for images that contain none of
the target foods. Keep photos from the same meal, burst, or recording session
in the same split to reduce train/test leakage.

## Install

Use Python 3.10 or newer. From this folder in PowerShell:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

If PowerShell blocks activation scripts, run the environment's Python and pip
directly instead:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Train and evaluate

Check that all splits and labels are valid without installing the model library:

```powershell
python train.py --validate-only
```

Train the model after the dataset check passes:

```powershell
python train.py
```

The default uses the small YOLO11 nano pretrained checkpoint, 100 epochs,
640-pixel images, and batch size 8. Ultralytics downloads its initial checkpoint
on first use. To force CPU or reduce memory use:

```powershell
python train.py --device cpu --batch 2
```

Training validates the dataset splits and labels before starting, then evaluates
the trained best checkpoint on the separate test split. Results and weights are
written under `runs/food-detect/`.

## Predict

```powershell
python predict.py "D:\path\to\meal.jpg"
```

Predicted images are saved under `runs/food-predict/`.

Before using Ultralytics in a distributed or commercial product, review its
[license terms](https://www.ultralytics.com/license). Use images and annotations
that you have permission to use.
