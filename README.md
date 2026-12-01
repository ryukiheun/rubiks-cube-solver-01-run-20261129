# rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ryukiheun/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ryukiheun/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A from-scratch two-phase (Kociemba-style) Rubik's cube solver in TypeScript.

`main.ts` reads `/input/<id>/cube.txt` (54-char facelet string) and writes
`/output/<id>/solution.txt` for each instance. Phase 1 solves corner/edge
orientation and the UD slice (IDA* with BFS pruning tables generated at
startup); phase 2 solves the remaining permutation (corner/UD-edge/slice-edge
coordinates, same IDA* structure). Search is budgeted by fixed node counts
only, so repeated runs are byte-identical.
