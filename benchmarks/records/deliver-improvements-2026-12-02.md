# Making `/somi-deliver` cost less, 2026-11-30 to 2026-12-02

Four recordings on the benchmark's medium tasks (MD1–MD4 and MD8), all under rule 3ec4b1918ad3. Session model claude-sonnet-5-5,
low tier claude-haiku-5-5, high tier claude-opus-5-5. The baseline is `somi5-deliver` at the bench's pinned plugin, from before 5.3.
A strict success passes the hidden tests, kills at least 60% of the reference's mutants with its own tests, and passes the quality
gate frozen at the pin. Ratios are per draw, blocked by task, with a 90% interval. Each run had the maintainer's go-ahead and budget.

| Recording | Draws | What it asked | Result |
|---|---|---|---|
| [screen](screen-3ec4b1918ad3.md) | k=2, 5 arms | Which of four changes, each on its own, saves 30%? | Medium tiers for the trace and hardening (`deliver-cost-tiers`) 0.65x dollars, 8 vs 8 strict. The overlap 0.90x wall time, the architecture lens 0.92x dollars, per-line verify 6 vs 8 strict: none passes. |
| [confirm](confirm-3ec4b1918ad3.md) | k=4 | Does medium tiers hold at k=4? | 0.76x dollars (0.66–0.88), 19 vs 18 strict: over the 0.7x screening bar. |
| [combine](combine-3ec4b1918ad3.md) | k=4 | Medium tiers, the overlap and the lens together, at a 0.8x bar | 0.71x dollars (0.59–0.84), 0.87x wall time (0.74–1.02), 19 vs 17 strict: clears. |
| [release](release-3ec4b1918ad3.md) | k=4 | 5.4.0 as published, unpatched, against combine's baseline draws | 0.88x dollars (0.78–0.98), 1.01x wall time (0.91–1.12), 19 vs 17 strict: misses 0.8x. |

5.4.0 ships on the release recording, at the maintainer's decision: it costs less than the baseline, takes as long, and has more
strict successes. Its baseline draws were recorded in the combine run, so any drift between the two days is in the ratio.

Where the release gives back part of the combined arm's saving is in [release-3ec4b1918ad3-stages.md](release-3ec4b1918ad3-stages.md),
from each draw's spend split over its stage agents, with no new draws:

- The trace and hardening moved from Opus to Sonnet, as intended: Opus −$0.82, Sonnet +$0.31 a draw.
- The step 5.3 added, which builds a request line the trace left open again on high, ran in 17 of 20 draws at $0.17 a draw on Opus.
  Strict successes were 19 of 20 with it and 19 of 20 in the combined arm without it.
- Plans split the work into more milestones (1.9 build agents a draw against 1.4), about $0.11 more on Sonnet.

The clean-code metric (class methods over the limit per 100 changed lines) was 0 in every arm, so no recording here can say whether
the architecture lens or the design guardrails change the code's shape. C# draws are not measured by it.

Hidden test names are left out of the records: they carry pass counts, not the names of the tests that failed. The Reading section
of each record is left for a person who has read the transcripts.
