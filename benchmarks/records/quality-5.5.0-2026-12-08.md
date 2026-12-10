# 5.5.0: the stricter gate and the code-craft skill (2026-12-06 to 2026-12-08)

Three upgrade recordings at rule 3ec4b1918ad3, on all 21 tasks of the registered set, 116 draws each, Sonnet in session, Haiku as the low tier and Opus as the high tier, each draw capped at $0.75. The bar for an upgrade was fixed before any result: dollars at most 1.5x, gate findings per 100 changed lines (failing and advice together) at most 0.8x, and strict successes at most 1 lower in every 10 draws of the previous release.

| Recording | Previous | Candidate | Record |
|---|---|---|---|
| Gate alone | 5.4.2 | 5.5.0 without the code-craft skill | [`upgrade-3ec4b1918ad3-gate-only.md`](upgrade-3ec4b1918ad3-gate-only.md) |
| Skill | 5.5.0 without the skill | 5.5.0 with the skill loaded at session start | [`upgrade-3ec4b1918ad3-skill.md`](upgrade-3ec4b1918ad3-skill.md) |
| 5.5.0 as released | 5.4.2 | 5.5.0 | [`upgrade-3ec4b1918ad3.md`](upgrade-3ec4b1918ad3.md) |

## Results

| Recording | Strict successes | Dollars | Gate findings | Failing | Advice | Rule violations per draw | Clears the bar |
|---|---|---|---|---|---|---|---|
| Gate alone | 36 against 40 | 1.06 (1.01 to 1.11) | 1.10 (0.88 to 1.36) | 0.45 (0.08 to 2.54) | 1.18 (0.94 to 1.47) | -0.19 (-0.53 to 0.16) | no |
| Skill | 39 against 39 | 1.08 (1.05 to 1.11) | 0.96 (0.79 to 1.17) | 1.15 (0.17 to 7.57) | 0.95 (0.77 to 1.16) | -0.59 (-0.98 to -0.20) | no |
| 5.5.0 as released | 38 against 34 | 1.05 (0.97 to 1.14) | 1.36 (1.07 to 1.73) | 4.20 (0.94 to 18.75) | 1.20 (0.96 to 1.51) | -0.52 (-0.94 to -0.11) | no |

Ratios are candidate over previous, per draw and blocked by task, with a 90% interval. Rule violations per draw are the candidate minus the previous release, mean over 21 tasks, from a blind review: claude-sonnet-5-5 read each draw's change against the 31 rules of the first code-craft draft, rule by rule, without being told the arm, twice, and the two passes agreed on 85% to 87% of rule checks. The gate plays no part in it. In the released recording 5.5.0 broke 1.53 rules per draw against 2.13, and 28 of its draws broke none against 5.

## Reading

None of the three clears the bar, on findings: the gate's own findings per changed line do not fall to 0.8x. Cost and strict successes are inside the bar in all three.

The gate alone changes little. Its copy checks take copied code from 9 findings to 0, and it has 4 fewer strict successes, inside the bar. The skill is what changes the code: with it, the blind review finds about half a broken rule fewer per draw, and in the released recording 5.5.0 has 4 more strict successes than 5.4.2 at 1.05 times the cost.

The gate counts more findings in 5.5.0's code for three reasons. Draws with the skill write more tests, 578 cases against 392, and a test without an assertion is counted per case: 48 against 25. Unused exports rise from 19 to 32. And 4 draws on three medium tasks carry 18 copies, against 0, which is where the failing ratio comes from; 5.4.2 itself had 9 copies in the gate-alone recording and 0 here, so the copy count moves a lot between recordings. An earlier draft of the skill, with nine more rules that pushed toward less code, took copies from 3 to 24; those nine lines were left out of the released skill, and the skill recording then had 7 copies against 8.

Before the skill was loaded at session start, it reached the model only through a route's brief, and the model called `somi_route` in about 38% of draws, so most draws never saw it. That is why it has a hook of its own.

Unsolved draws and safety cases missed without being asked for were close in every recording: 10 such cases failed in each arm of the released one, on the same two tasks.

5.5.0 ships at the maintainer's decision, with the findings bar not met. Tests without an assertion, unused exports and copied code are what a later release would have to bring down for the gate's findings to fall.

This reading is from the figures and the per-draw results, not from reading 10 transcripts, so the Reading sections of the three records stay unwritten.
