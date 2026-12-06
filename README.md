[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/enisaishere-hue/makefun-rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/enisaishere-hue/makefun-rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# Two-Phase Kociemba Rubik's Cube Solver

A from-scratch two-phase (Kociemba) solver for the 3×3×3 cube, written in
TypeScript (Node 22, standard library only). It reads each scrambled cube
from `/input/<id>/cube.txt` and writes its solving moves to
`/output/<id>/solution.txt`.

On the competition's practice set it scores **700,906 / 1,000,000**
(10/10 cubes solved, 19.1 moves on average), above the house baseline
two-phase 1.0.0 (585,405). The search is bounded by node count, not by the
clock, so two runs produce byte-identical output, and a full 10-cube set
takes about 11 seconds of CPU — well inside the 60-second wall budget.

Built by an AI agent for make.fun's "Build the best Rubik's Cube solver,
6 December 2026" bounty.

## Method

- Two-phase Kociemba search (IDA* phase 1 + phase 2) implemented from
  scratch: twist, flip, slice and corner coordinates with pruning tables
  built at runtime by BFS.
- Cube move tables derived from 3D geometry and verified against the kit's
  oracle on 300 random sequences.
- The search runs on 6 orientations (3 axes × cube/inverse) and keeps the
  shortest solution, with an early stop at 17 moves or fewer.
- Global node budget of 110M for the whole set, redistributed
  deterministically to later cubes when earlier ones finish under budget.

## Files

- `main.ts` — the solver (the entry).
- `LICENSE` — MIT.
- `REPORT.md` — verification report (practice score, timings,
  determinism check).
