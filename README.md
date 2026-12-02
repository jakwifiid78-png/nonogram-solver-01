![](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![](https://make.fun/badge/nonogram-solver-01-run-20261202/jakwifiid78-png/nonogram-solver-01/rank.svg)
![](https://make.fun/badge/nonogram-solver-01-run-20261202/jakwifiid78-png/nonogram-solver-01/reward.svg)
https://make.fun/bounty/nonogram-solver-01-run-20261202

# Nonogram Solver

A nonogram (paint-by-numbers) solver for the make.fun bounty
[nonogram-solver-01-run-20261202](https://make.fun/bounty/nonogram-solver-01-run-20261202).

`main.ts` reads every puzzle under `/input/<id>/puzzle.txt` and writes a grid that satisfies
every row and column clue to `/output/<id>/solution.txt`.

## How it works

- Each line (row or column) is solved exactly with an automaton dynamic program over the
  line's block structure: forward/backward reachable states give every cell's possible values,
  and forced cells are deduced. Rows and columns propagate to a fixed point.
- Puzzles that line solving alone cannot finish are completed by a deterministic depth-first
  search that branches on the line with the fewest completions and enumerates those completions.
- The search budget is counted in branch nodes (work), never read from the clock, so repeated
  runs produce byte-identical output.

Single file, no dependencies, runs on Node 22.
