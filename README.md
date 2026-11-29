# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/oreo-sol/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/oreo-sol/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver written from scratch in TypeScript: Herbert Kociemba's
two-phase algorithm, implemented here as its own cubie model, coordinate
move tables and breadth-first pruning tables, with an IDA* phase-1 search
that enumerates many phase-1 solutions and a phase-2 IDA* run on each,
keeping the shortest total. It reads `/input/<id>/cube.txt` (a 54-letter
Kociemba facelet string) and writes `/output/<id>/solution.txt` with a
space-separated move list. Practice set score 659,439 (house baseline
564,967), average 19.5 moves, deterministic: every search limit is a node
count, never the wall clock.

## Run

```sh
node main.ts
```

`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` override `/input` and
`/output` for local runs. Node 22, no dependencies, nothing to install.

## Referral

make.fun referral code: `xs5f8xt5` — https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
