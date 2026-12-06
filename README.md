# Meridian Cube — Rubik's Cube Solver

[![Bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/aldisahreva28-tech/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/aldisahreva28-tech/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver for the [make.fun bounty "Build the best Rubik's Cube solver, 6 December 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

## How it works

`main.ts` (Node 22, no dependencies) implements Kociemba's two-phase
algorithm, written from scratch:

- The cube is kept in cubie form (corner/edge permutation and orientation).
- **Phase 1** drives the cube into the subgroup G1 (every corner and edge
  oriented, the four middle-slice edges inside the middle slice) using the
  coordinates twist (3^7), flip (2^11) and slice (11,880).
- **Phase 2** finishes inside G1 with the coordinates corner permutation
  (8!), edge permutation of the eight U/D edges (8!) and slice permutation
  (4!).
- All pruning tables are built at start-up by breadth-first search over the
  coordinate move tables. The search is a deterministic depth-first
  iterative-deepening search: phase-1 sequences are enumerated per depth
  (first the plain depth-first order, then a second pass spread evenly over
  all eighteen first moves), and each phase-1 sequence is finished by a
  phase-2 search deepened one move at a time from its lower bound, so the
  first solution found for a prefix is the shortest one for it.
- Work budgets are counted in search nodes, never in wall-clock time, so two
  executions always write the same bytes.

## Practice result

Graded locally with the kit (`grade-local --driver process`):

- **Score 653,866 / 1,000,000** — all 10 instances answered, all solved.
- Solution lengths: 20, 20, 20, 21, 19, 20, 21, 19, 19, 21 moves.
- Wall time about 17 s of the 60 s budget per execution, deterministic
  (two executions byte-identical).

## Run

```sh
MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts
```

Reads `<input>/<id>/cube.txt` for every instance and writes
`<output>/<id>/solution.txt` (moves separated by spaces, e.g. `U R2 F'`).
