# rubiks-cube-solver

A from-scratch two-phase (Kociemba-style) Rubik's cube solver in TypeScript.

`main.ts` reads `/input/<id>/cube.txt` (54-char facelet string) and writes
`/output/<id>/solution.txt` for each instance. Phase 1 solves corner/edge
orientation and the UD slice (IDA* with BFS pruning tables generated at
startup); phase 2 solves the remaining permutation (corner/UD-edge/slice-edge
coordinates, same IDA* structure). Search is budgeted by fixed node counts
only, so repeated runs are byte-identical.
