# Model Card: CivicSense (Multilingual Civic Complaint NLP)

## Status
**Not yet trained.** No classifier artifact (`models/civicsense/classifier.joblib`) is bundled with the repository. Until trained on real labelled English, Hindi (Devanagari), and Hinglish civic complaints via `ml/civicsense/train.py`, CivicSense returns `status="not_trained"` for category classification and exposes only transparent rule-based script detection and severity cues (`cue_source="rule_lexicon"`).

## Intended Use
- Detect the writing script of a citizen report note (`en`, `hi_devanagari`, `hinglish`, `mixed`, `empty`).
- Surface transparent operational severity cues (e.g., `electrical_hazard`, `deep_waterlogging`, `critical_facility_access`, `road_blocked_or_overflow`) for triage visibility.
- When trained, suggest one of the five civic issue categories (`PTH`, `GAR`, `WTR`, `LGT`, `INF`) using `paraphrase-multilingual-MiniLM-L12-v2` sentence embeddings + balanced `LogisticRegression` (or a CPU-only char+word TF-IDF baseline via `--encoder tfidf`).

## Training Data Requirements
- UTF-8 CSV with columns `text,label` covering real English, Devanagari Hindi, and Romanised Hindi (Hinglish) complaints across Indore categories (`PTH`, `GAR`, `WTR`, `LGT`, `INF`).
- Never fabricate synthetic complaints as production evaluation metrics.

## Evaluation Protocol
- Stratified held-out test split (`--test-size 0.25` default).
- Reports per-class precision/recall/F1, macro F1, and per-script accuracy (`en`, `hi_devanagari`, `hinglish`, `mixed`) into `models/civicsense/metrics.json`.

## Known Limitations
- Hinglish spelling varies widely (e.g., `pani` / `paani`, `gaddha` / `gadda`, `kachra` / `kachara`); char n-grams and multilingual transformers mitigate this but performance depends on having real Indore Hinglish examples in the training CSV.
- Empty or photo-only submissions intentionally return `status="empty_text"` with no fabricated cues or predictions.
- Lexicon severity cues are deterministic keyword matches, not calibrated risk probabilities.
