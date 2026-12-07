# 0117 — AD17: invalid-instruction classification pilot (experimental, owner-approved 2026-12-07)

**Change.** `tools/build/src/foundation/invalid-instruction.ts` (development only) builds a synthetic set from the repository's own lesson
templates, splits it by source lesson, drops evaluation instructions seen in training, and compares a majority baseline, the compiler and a small
logistic regression. Run `node tools/build/dist/foundation/invalid-instruction.js`; the dataset, model and report stay in `local/ml/`.

**Wire, version, capability.** None. No new dependency; PyTorch, DVC and MLflow were not needed.

**Authority.** The compiler decides. `decide` lets a model only flag an accepted lesson, never accept a rejected one. Nothing is promoted or
wired into authoring.

**Limits.** The invalid cases are simple constructed mutations, so scores say nothing about real authoring mistakes. The compiler already rejects
all of them, so the model adds no demonstrated value. Real-data training is **NOT RUN**: no record is published with training rights
(`dataset.ts` eligibility is unchanged).
