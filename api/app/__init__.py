"""CityPulse API package bootstrap."""

from __future__ import annotations

import os

# Keep OpenBLAS/OMP single-threaded so cv2/scikit-learn never fail with memory
# allocation errors on constrained host environments.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
