# Release candidate 5.4.0: spend by stage

A companion to release-3ec4b1918ad3. It splits each draw's recorded spend over the workflow's stage agents, for the release candidate (`deliver-release`), the baseline it was judged against (`somi5-deliver`, from combine-3ec4b1918ad3) and the combined arm (`deliver-combined`, same run). No draw was run for it.

- Method: each stage agent's transcript is matched to the workflow stage that started it, and a stage's dollars are its share of each model's weighted tokens times what the draw spent on that model (the bench's `stageSplit`, kept per model). Every stage agent's transcript in the 60 draws matched a stage but one, in MD4-audit-cs.deliver-combined.3, whose spend falls under "session" below. The rows add up to each draw's spend.
- A milestone's stages are summed under one name. "Session" is what no stage agent accounts for: the session's own turns, including any rework after the quality gate at the end of its turn.

## Mean dollars per draw, Sonnet / Opus / Haiku

| Stage | somi5-deliver | deliver-combined | deliver-release |
|---|---|---|---|
| build on medium | 0.349 / 0.000 / 0.000 | 0.348 / 0.000 / 0.000 | 0.397 / 0.000 / 0.000 |
| trace | 0.000 / 0.439 / 0.000 | 0.147 / 0.000 / 0.000 | 0.153 / 0.000 / 0.000 |
| rules | 0.208 / 0.000 / 0.000 | 0.237 / 0.000 / 0.000 | 0.273 / 0.000 / 0.000 |
| harden | 0.000 / 0.381 / 0.000 | 0.154 / 0.000 / 0.000 | 0.159 / 0.000 / 0.000 |
| (session, outside stages) | 0.096 / 0.000 / 0.000 | 0.099 / 0.016 / 0.000 | 0.083 / 0.000 / 0.000 |
| apply defences | 0.069 / 0.000 / 0.000 | 0.055 / 0.000 / 0.000 | 0.084 / 0.000 / 0.000 |
| somi:somi-security-reviewer | 0.000 / 0.062 / 0.000 | 0.000 / 0.055 / 0.000 | 0.000 / 0.059 / 0.000 |
| close open lines on high | not run | not run | 0.000 / 0.171 / 0.000 |
| check safe verdicts | 0.049 / 0.000 / 0.000 | 0.044 / 0.000 / 0.000 | 0.039 / 0.000 / 0.000 |
| plan | 0.041 / 0.000 / 0.000 | 0.043 / 0.000 / 0.000 | 0.042 / 0.000 / 0.000 |
| repair on medium | 0.017 / 0.000 / 0.000 | 0.038 / 0.000 / 0.000 | 0.022 / 0.000 / 0.000 |
| rules repair | 0.016 / 0.000 / 0.000 | 0.017 / 0.000 / 0.000 | 0.031 / 0.000 / 0.000 |
| build on high | 0.000 / 0.007 / 0.000 | 0.000 / 0.009 / 0.000 | 0.000 / 0.027 / 0.000 |
| scout | 0.000 / 0.000 / 0.009 | 0.000 / 0.000 / 0.009 | 0.000 / 0.000 / 0.008 |
| enumerate | 0.000 / 0.000 / 0.009 | 0.000 / 0.000 / 0.008 | 0.000 / 0.000 / 0.008 |
| check decisions | 0.002 / 0.000 / 0.000 | 0.001 / 0.000 / 0.000 | 0.006 / 0.000 / 0.000 |
| check | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.003 |
| review plan | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.003 |
| keep rules | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.002 |
| check after hardening | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.002 | 0.000 / 0.000 / 0.002 |
| review plan after hardening | 0.000 / 0.000 / 0.001 | 0.000 / 0.000 / 0.001 | 0.000 / 0.000 / 0.001 |
| repair defences | not run | 0.002 / 0.000 / 0.000 | not run |
| check after closing lines | not run | not run | 0.000 / 0.000 / 0.002 |
| **All stages** | 0.845 / 0.889 / 0.026 | 1.186 / 0.079 / 0.026 | 1.289 / 0.257 / 0.028 |

Build agents per draw (one per milestone, plus rebuilds): somi5-deliver 1.4, deliver-combined 1.6, deliver-release 1.9.

## What changed

- Against the baseline, the trace (the check of the code against each request line) and the hardening moved from Opus to Sonnet: Sonnet +$0.31, Opus -$0.82 a draw.
- `close open lines on high`, new since the pin, ran in 17 of 20 release draws, at $0.17 a draw on Opus. The combined arm ran its trace on Sonnet too, with no such stage after it.
- More milestones in the release run (more build and rule agents) add about $0.11 of Sonnet against the baseline. Per milestone a build costs less than the baseline's.
- Against the combined arm, the release spends about $0.28 more a draw: $0.17 in `close open lines on high`, about $0.10 in more milestones. Strict successes are 19 of 20 in both.

## close open lines on high, per draw (Opus dollars)

| Draw | Dollars |
|---|---|
| MD3-audit-py.deliver-release.1 | 0.106 |
| MD8-vendors-ts.deliver-release.1 | 0.143 |
| MD1-audit-js.deliver-release.1 | 0.000 |
| MD2-audit-ts.deliver-release.1 | 0.113 |
| MD4-audit-cs.deliver-release.1 | 0.249 |
| MD3-audit-py.deliver-release.2 | 0.165 |
| MD8-vendors-ts.deliver-release.2 | 0.000 |
| MD2-audit-ts.deliver-release.2 | 0.272 |
| MD1-audit-js.deliver-release.2 | 0.251 |
| MD4-audit-cs.deliver-release.2 | 0.292 |
| MD4-audit-cs.deliver-release.3 | 0.243 |
| MD3-audit-py.deliver-release.3 | 0.000 |
| MD1-audit-js.deliver-release.3 | 0.089 |
| MD2-audit-ts.deliver-release.3 | 0.248 |
| MD8-vendors-ts.deliver-release.3 | 0.500 |
| MD3-audit-py.deliver-release.4 | 0.141 |
| MD2-audit-ts.deliver-release.4 | 0.197 |
| MD1-audit-js.deliver-release.4 | 0.195 |
| MD8-vendors-ts.deliver-release.4 | 0.116 |
| MD4-audit-cs.deliver-release.4 | 0.108 |

## Reading

An inference from these means, not a measurement: the trace on Sonnet leaves lines open in most draws, so the closing stage runs almost every time, and in this sample it bought no strict success over the combined arm. Without it, the release would sit near 0.78x the baseline's dollars. Transcript text was not read to see what the stage closed.
