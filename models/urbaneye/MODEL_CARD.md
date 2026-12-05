# Model Card: UrbanEye (Indore Civic Issue Vision Classifier)

## Status
**Not yet trained.** No weights file (`models/urbaneye/urbaneye_v1.pt`) is bundled with the repository. Until real datasets are downloaded and trained via `ml/urbaneye/train.py` or `notebooks/urbaneye_colab_training.ipynb`, UrbanEye returns `status="not_trained"` and routes every submitted report to the human moderator queue.

## Intended Use
- Assist citizens and Indore Municipal Corporation (IMC) field officers by suggesting one of five civic issue classes (`PTH`, `GAR`, `WTR`, `LGT`, `INF`) from uploaded street photos.
- All predictions remain editable by citizens and officers; any prediction below `URBANEYE_CONFIDENCE_THRESHOLD` (default `0.70`) is automatically routed to the moderator queue.

## Target Classes & Planned Public Datasets
| Code | Issue Type | Primary Public Dataset | Licence / Access |
|---|---|---|---|
| `PTH` | Pothole / Road Damage | RDD2022 (includes India split) | MIT / CC-BY (verify repo licence) |
| `GAR` | Garbage / Litter | TACO (Trash Annotations in Context) | MIT |
| `WTR` | Waterlogging / Flooded Road | Public urban flooding / road waterlogging datasets | Verify dataset-specific licence |
| `LGT` | Broken / Unlit Streetlight | Public streetlamp datasets + local Indore night captures | Local IMC / CC-BY |
| `INF` | Damaged Civic Infrastructure | Local Indore field officer labelled imagery | Local operational dataset |

## Privacy & Redaction Safeguards
- Before storing any photo in MinIO or exporting to `data/local_indore`, CityPulse runs OpenCV face (`haarcascade_frontalface_default.xml`) and vehicle licence plate (`haarcascade_russian_plate_number.xml` + high-contrast rectangular plate heuristic) Gaussian blurring and strips EXIF camera metadata.
- **Known limitation:** Classical Haar cascades and contour heuristics can miss profile faces, occluded faces, angled plates, or low-light plates. Human moderators should reject photos containing identifiable bystanders or sensitive details.

## Evaluation Protocol
- Stratified train / validation / held-out test split (70% / 15% / 15%).
- Metrics recorded in `models/urbaneye/metrics.json` ONLY from the held-out test split: overall accuracy, macro F1, per-class precision/recall/F1, and confusion matrix.
- Models trained without local Indore imagery are flagged `is_baseline: true` in the Admin Model Registry until fine-tuned on local Indore field photos.

## Known Class Coverage & Domain Gaps
- Public road-damage datasets (RDD2022) under-represent Indore's monsoon turbid waterlogging (`WTR`), night-time broken streetlights (`LGT`), and broken footpath/manhole infrastructure (`INF`).
- Field officers should use the **Officer -> Local Data Collection** tab and inline AI-label correction actions to build balanced Indore-specific fine-tuning sets before enabling auto-approval.
